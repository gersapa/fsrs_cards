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
import socket
import sqlite3
import sys
import threading
import time
import traceback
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
from fsrs_cards_api.infrastructure.media.store import media_library_path_for
from fsrs_cards_api.modules.maintenance.errors import BackupError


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


def backup_before_migration(database_url: str) -> BackupEntry | None:
    """Snapshot an existing older library before Alembic mutates it."""
    path = _sqlite_path(database_url)
    if path is None or not path.exists():
        return None
    current = read_schema_version(database_url)
    if current is not None and current >= EXPECTED_SCHEMA_VERSION:
        return None
    backup_dir = path.parent / "backups"
    try:
        return BackupService(
            path,
            SystemClock(),
            media_library_path=media_library_path_for(database_url),
        ).create("pre-migration")
    except BackupError as exc:
        raise RuntimeError(
            "Refusing to migrate without a pre-migration backup in "
            f"{backup_dir}: {exc}"
        ) from exc


def create_startup_daily_backup(database_url: str) -> BackupEntry | None:
    """Create at most one daily snapshot per 24 hours; never block startup."""
    path = _sqlite_path(database_url)
    if path is None or not path.exists():
        return None
    try:
        return BackupService(
            path,
            SystemClock(),
            media_library_path=media_library_path_for(database_url),
        ).ensure_daily()
    except Exception:
        logging.getLogger(__name__).warning(
            "Daily library backup failed; continuing startup.",
            exc_info=True,
        )
        return None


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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="fsrs-cards-api")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, stream=sys.stderr)
    context: AppContext | None = None
    sock: socket.socket | None = None
    try:
        database_url = default_database_url()
        assert_supported_schema(database_url)
        branch = _sqlite_path(database_url)
        library_existed = branch is not None and branch.exists()
        backup_before_migration(database_url)
        migrate(database_url)
        if library_existed:
            create_startup_daily_backup(database_url)

        context = create_app_context(database_url=database_url)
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
