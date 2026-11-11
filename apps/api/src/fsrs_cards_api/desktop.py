"""Frozen desktop backend entry point.

The Tauri shell launches this process with ``LIBRARY_PATH`` pointed at the user's
local app-data library. It migrates before serving, announces the bound port on
stdout, and exits when the parent closes its stdin pipe.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import shutil
import socket
import sqlite3
import sys
import threading
import time
import traceback
import unicodedata
from datetime import UTC, datetime
from pathlib import Path

import uvicorn
from alembic import command
from alembic.config import Config
from fsrs_core.kernel.clock import SystemClock
from sqlalchemy.engine import make_url

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import (
    AppContext,
    create_app_context,
    default_database_url,
)
from fsrs_cards_api.infrastructure.backup.service import BackupEntry, BackupService
from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.infrastructure.media.blobs import MediaBlobStore
from fsrs_cards_api.infrastructure.media.store import (
    media_blob_root_for,
    media_library_path_for,
)
from fsrs_cards_api.modules.maintenance.errors import (
    BackupError,
)


def bundle_root() -> Path:
    """Return the one-dir bundle root, or the API source root in development."""
    meipass = getattr(sys, "_MEIPASS", None)
    if isinstance(meipass, str):
        return Path(meipass)
    return Path(__file__).resolve().parents[2]


def _migration_candidates() -> list[Path]:
    roots: list[Path] = [bundle_root()]
    meipass = getattr(sys, "_MEIPASS", None)
    if isinstance(meipass, str):
        bundled = Path(meipass)
        roots.extend([bundled, bundled / "_internal", bundled.parent / "_internal"])
    executable_dir = Path(sys.executable).resolve().parent
    roots.extend([executable_dir, executable_dir / "_internal"])
    roots.append(Path(__file__).resolve().parents[2])
    return [root / "migrations" for root in roots]


def migrations_dir() -> Path:
    candidates = _migration_candidates()
    for candidate in candidates:
        if (candidate / "env.py").is_file():
            return candidate
    tried = ", ".join(str(candidate) for candidate in candidates)
    raise RuntimeError(f"Bundled Alembic migrations were not found. Tried: {tried}")


def _sqlite_path(database_url: str) -> Path | None:
    parsed = make_url(database_url)
    if parsed.get_backend_name() != "sqlite":
        return None
    database = parsed.database
    if not database or database == ":memory:":
        return None
    return Path(database)


def read_schema_version(database_url: str) -> int | None:
    path = _sqlite_path(database_url)
    if path is None or not path.exists():
        return None
    connection = sqlite3.connect(path)
    try:
        row = connection.execute(
            "SELECT schema_version FROM library_meta"
        ).fetchone()
    except sqlite3.Error:
        return None
    finally:
        connection.close()
    return int(row[0]) if row else None


def assert_supported_schema(database_url: str) -> None:
    current = read_schema_version(database_url)
    if current is not None and current > EXPECTED_SCHEMA_VERSION:
        raise RuntimeError(
            f"Library schema {current} is newer than this app supports "
            f"({EXPECTED_SCHEMA_VERSION}). Update FSRS Cards."
        )


def read_backup_settings(database_url: str) -> str | None:
    """Read the local profile's backup folder, tolerating an older schema.

    This runs before and after migrations, so it must not depend on the live
    ORM metadata. A missing table, row, or malformed value means the default.
    The read is read-only so preflight cannot create WAL/SHM state.
    """
    path = _sqlite_path(database_url)
    if path is None or not path.exists():
        return None
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(
            f"{path.resolve().as_uri()}?mode=ro",
            uri=True,
            timeout=5,
        )
        row = connection.execute(
            "SELECT bs.directory "
            "FROM backup_settings bs "
            "JOIN users u ON u.user_id = bs.user_id "
            "WHERE u.is_local = 1 "
            "ORDER BY u.created_at LIMIT 1"
        ).fetchone()
    except (sqlite3.Error, OSError, ValueError):
        return None
    finally:
        if connection is not None:
            connection.close()
    if row is None or not row[0]:
        return None
    candidate = Path(str(row[0])).expanduser()
    if not candidate.is_absolute():
        logging.getLogger(__name__).warning(
            "Ignoring the relative backup folder %s; using the default.",
            row[0],
        )
        return None
    return str(candidate)


def _backup_service(
    database_url: str,
    path: Path,
    *,
    backup_dir: Path | None = None,
) -> BackupService:
    media_path = media_library_path_for(database_url)
    blob_store = (
        MediaBlobStore(media_blob_root_for(media_path))
        if media_path is not None
        else None
    )
    return BackupService(
        path,
        SystemClock(),
        backup_dir=backup_dir,
        media_library_path=media_path,
        media_blob_root=blob_store.root if blob_store is not None else None,
        media_blob_lock=blob_store.lock if blob_store is not None else None,
    )


def backup_before_migration(database_url: str) -> BackupEntry | None:
    """Snapshot an existing older library before Alembic mutates it.

    The recovery snapshot always lives beside the library. A configured backup
    folder receives a best-effort copy so a disconnected drive can never block
    or delay a schema upgrade.
    """
    path = _sqlite_path(database_url)
    if path is None or not path.exists():
        return None
    current = read_schema_version(database_url)
    if current is not None and current >= EXPECTED_SCHEMA_VERSION:
        return None
    directory = read_backup_settings(database_url)
    service = _backup_service(database_url, path)
    try:
        entry = service.create("pre-migration")
    except BackupError as exc:
        raise RuntimeError(
            "Refusing to migrate without a pre-migration backup in "
            f"{path.parent / 'backups'}: {exc}"
        ) from exc

    if directory is not None:
        if entry.media_format == "current":
            logging.getLogger(__name__).warning(
                "The pre-migration snapshot includes incremental images in the "
                "local backups folder; use Save a backup folder after launch to "
                "copy it to %s.",
                directory,
            )
        else:
            try:
                target_dir = Path(directory).expanduser()
                target_dir.mkdir(parents=True, exist_ok=True)
                shutil.copy2(entry.path, target_dir / entry.name)
                media = entry.path.with_name(
                    entry.name[: -len(".sqlite")] + ".media.sqlite"
                )
                if media.is_file():
                    shutil.copy2(media, target_dir / media.name)
            except OSError:
                logging.getLogger(__name__).warning(
                    "Could not copy the pre-migration snapshot to %s; the local "
                    "snapshot remains.",
                    directory,
                    exc_info=True,
                )
    return entry


def create_startup_backup(context: AppContext) -> BackupEntry | None:
    """Create at most one daily snapshot per 24 hours; never block startup.

    This runs after the app context exists so the one-time media upgrade has
    completed and the snapshot can use the incremental image store.
    """
    if context.library_file is None or not Path(context.library_file).is_file():
        return None
    service = context.maintenance_service
    if not service.supported:
        return None
    try:
        return service.ensure_automatic(context.local_profile_id())
    except Exception:
        logging.getLogger(__name__).warning(
            "Daily library backup failed; continuing startup.",
            exc_info=True,
        )
        return None


def _automatic_backup_loop(
    context: AppContext,
    stop: threading.Event,
) -> None:
    """Create automatic snapshots while the desktop sidecar is running."""
    service = context.maintenance_service
    if not service.supported:
        return
    try:
        user = context.local_profile_id()
    except Exception:
        logging.getLogger(__name__).warning(
            "Could not resolve the local profile for automatic backups.",
            exc_info=True,
        )
        return
    logger = logging.getLogger(__name__)
    while not stop.wait(60):
        try:
            service.ensure_automatic(user)
        except Exception:
            logger.warning(
                "Automatic library backup failed; retrying later.",
                exc_info=True,
            )


def migrate(database_url: str) -> None:
    """Run Alembic in-process against an explicit URL.

    ``migrations/env.py`` gives ``DATABASE_URL`` priority, so align it for the
    duration of the upgrade and restore the inherited value afterwards.
    """
    config = Config()
    config.set_main_option("script_location", str(migrations_dir()))
    config.set_main_option("sqlalchemy.url", database_url)
    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = database_url
    try:
        command.upgrade(config, "head")
    finally:
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous


def bind_socket(host: str, port: int) -> socket.socket:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind((host, port))
    sock.listen(2048)
    return sock


def emit(event: str, **fields: object) -> None:
    print(json.dumps({"event": event, **fields}), flush=True)


def _watch_parent(server: uvicorn.Server) -> None:
    """Exit when the Tauri shell closes the child's stdin pipe."""
    if sys.stdin is None:
        return
    try:
        sys.stdin.read(1)
    except Exception:
        pass
    server.should_exit = True
    time.sleep(10)
    os._exit(0)


def _checkpoint_wal(database_url: str) -> None:
    path = _sqlite_path(database_url)
    if path is None or not path.exists():
        return
    connection = sqlite3.connect(path)
    try:
        connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except sqlite3.Error:
        pass
    finally:
        connection.close()


def _run_profile_admin(args: argparse.Namespace) -> int:
    """Read-only (except snapshot/export) profile operations used by the shell.

    This runs before the database URL, migrations, or the HTTP server. Rust uses
    it to snapshot the old library before moving it, to inspect or export an
    inactive profile, and to read a password hint.
    """
    if not args.library:
        print(json.dumps({"error": "--library is required"}), flush=True)
        return 1
    library = Path(args.library).expanduser()
    if not library.is_absolute():
        library = library.resolve()
    if not library.is_file():
        print(
            json.dumps({"error": f"library not found: {library}"}),
            flush=True,
        )
        return 1
    database_url = f"sqlite+pysqlite:///{library.as_posix()}"
    try:
        if args.profile_admin == "snapshot":
            if not args.backup_dir:
                raise ValueError("--backup-dir is required for snapshot")
            backup_dir = Path(args.backup_dir).expanduser()
            service = _backup_service(database_url, library, backup_dir=backup_dir)
            entry = service.create("pre-migration")
            print(json.dumps({"ok": True, "path": str(entry.path)}), flush=True)
        elif args.profile_admin == "export":
            if not args.destination:
                raise ValueError("--destination is required for export")
            service = _backup_service(database_url, library)
            entry = service.export(Path(args.destination).expanduser(), overwrite=False)
            print(json.dumps({"ok": True, "path": str(entry.path)}), flush=True)
        elif args.profile_admin == "rename":
            if not args.name:
                raise ValueError("--name is required for rename")
            name = args.name.strip()
            if (
                not name
                or len(name) > 200
                or any(unicodedata.category(char) == "Cc" for char in name)
            ):
                raise ValueError(
                    "Enter a profile name of 1-200 characters without control characters."
                )
            connection = sqlite3.connect(
                f"{library.resolve().as_uri()}?mode=rw",
                uri=True,
                timeout=5,
            )
            try:
                row = connection.execute(
                    "SELECT password_hash FROM users "
                    "WHERE is_local = 1 ORDER BY created_at LIMIT 1"
                ).fetchone()
                if row is None:
                    raise ValueError("the library has no local profile")
                if row[0] is not None:
                    raise ValueError(
                        "Open and unlock this profile before renaming it."
                    )
                now = datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S.%f")
                connection.execute(
                    "UPDATE users SET display_name = ?, updated_at = ? "
                    "WHERE is_local = 1",
                    (name, now),
                )
                connection.commit()
            finally:
                connection.close()
            print(
                json.dumps({"ok": True, "displayName": name}),
                flush=True,
            )
        elif args.profile_admin in ("lock-state", "describe"):
            name = "Local user"
            locked = False
            try:
                connection = sqlite3.connect(
                    f"{library.resolve().as_uri()}?mode=ro",
                    uri=True,
                    timeout=5,
                )
                try:
                    row = connection.execute(
                        "SELECT display_name, password_hash FROM users "
                        "WHERE is_local = 1 ORDER BY created_at LIMIT 1"
                    ).fetchone()
                finally:
                    connection.close()
                if row is not None:
                    name = str(row[0]) if row[0] else name
                    locked = bool(row[1])
            except sqlite3.Error:
                # A lock hint is advisory; a missing/old table means unlocked.
                pass
            if args.profile_admin == "lock-state":
                print(json.dumps({"locked": locked}), flush=True)
            else:
                print(
                    json.dumps({"displayName": name, "locked": locked}),
                    flush=True,
                )
        else:
            raise ValueError(f"unknown profile admin operation: {args.profile_admin}")
        return 0
    except Exception as exc:
        print(json.dumps({"error": str(exc)}), flush=True)
        return 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="fsrs-cards-api")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument(
        "--profile-admin",
        choices=["snapshot", "export", "lock-state", "describe", "rename"],
        default=None,
    )
    parser.add_argument("--library", default=None)
    parser.add_argument("--backup-dir", default=None)
    parser.add_argument("--destination", default=None)
    parser.add_argument("--name", default=None)
    args = parser.parse_args(argv)

    if args.profile_admin is not None:
        return _run_profile_admin(args)

    logging.basicConfig(level=logging.INFO, stream=sys.stderr)
    context: AppContext | None = None
    sock: socket.socket | None = None
    backup_stop: threading.Event | None = None
    backup_thread: threading.Thread | None = None
    try:
        database_url = default_database_url()
        assert_supported_schema(database_url)
        branch = _sqlite_path(database_url)
        library_existed = branch is not None and branch.exists()
        backup_before_migration(database_url)
        migrate(database_url)

        context = create_app_context(database_url=database_url)
        if library_existed:
            create_startup_backup(context)
        if context.maintenance_service.supported:
            backup_stop = threading.Event()
            backup_thread = threading.Thread(
                target=_automatic_backup_loop,
                args=(context, backup_stop),
                daemon=True,
            )
            backup_thread.start()
        application = create_app(context)
        sock = bind_socket(args.host, args.port)
        bound_sock = sock
        server = uvicorn.Server(
            uvicorn.Config(
                application,
                log_config=None,
                log_level="warning",
                access_log=False,
                loop="asyncio",
                http="h11",
                ws="none",
                lifespan="off",
            )
        )

        def announce() -> None:
            while not server.started and not server.should_exit:
                time.sleep(0.02)
            if server.started:
                emit("ready", port=bound_sock.getsockname()[1], pid=os.getpid())

        threading.Thread(target=announce, daemon=True).start()
        threading.Thread(target=_watch_parent, args=(server,), daemon=True).start()
        server.run(sockets=[sock])
        return 0
    except Exception as exc:
        traceback.print_exc()
        emit("error", message=str(exc))
        return 1
    finally:
        if backup_stop is not None:
            backup_stop.set()
        if backup_thread is not None:
            backup_thread.join(timeout=5)
        if context is not None:
            context.dispose()
        if sock is not None:
            sock.close()
        try:
            _checkpoint_wal(default_database_url())
        except Exception:
            pass


if __name__ == "__main__":
    raise SystemExit(main())
