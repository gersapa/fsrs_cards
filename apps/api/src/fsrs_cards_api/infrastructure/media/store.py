"""Resolve, migrate, and version-check the companion media store.

Desktop SQLite uses a small metadata database plus a content-addressed blob root
with friendly file names. Hosted PostgreSQL keeps image bytes in the BLOB
column of the same table. The companion version is independent of the main
library schema.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import shutil
import sqlite3
import time
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from fsrs_core.kernel.clock import Clock
from sqlalchemy import Engine, inspect, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.engine import create_db_engine
from fsrs_cards_api.infrastructure.database.models import library_meta
from fsrs_cards_api.infrastructure.database.session import create_session_factory
from fsrs_cards_api.modules.media.models import MediaIndexRow

from .blobs import MediaBlobStore, base_storage_name, with_collision
from .models import media_files, media_meta, media_metadata

logger = logging.getLogger(__name__)

MEDIA_SCHEMA_VERSION = 6
# Version 2 introduced the file-backed blob store; backup format detection must
# treat it (and later versions) as blob-backed rather than as the legacy v1 BLOB.
MEDIA_BLOB_SCHEMA_VERSION = 2
MEDIA_DATABASE_ENV = "MEDIA_DATABASE_URL"
MIGRATION_MARKER_SUFFIX = ".migrating.json"

_MEDIA_FILES_V5_DDL = """
CREATE TABLE media_files (
    media_id CHAR(32) NOT NULL,
    user_id CHAR(32) NOT NULL,
    sha256 VARCHAR(64) NOT NULL,
    mime_type VARCHAR(32) NOT NULL,
    original_name VARCHAR(255) NOT NULL,
    byte_size INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_ms INTEGER,
    content BLOB,
    storage_name VARCHAR(255),
    created_at DATETIME NOT NULL,
    deleted_at DATETIME,
    CONSTRAINT pk_media_files PRIMARY KEY (media_id),
    CONSTRAINT uq_media_files_user_id_sha256 UNIQUE (user_id, sha256),
    CONSTRAINT ck_media_files_ck_media_files_byte_size CHECK (byte_size > 0),
    CONSTRAINT ck_media_files_ck_media_files_dimensions CHECK (
        (width IS NULL AND height IS NULL) OR (width > 0 AND height > 0)
    ),
    CONSTRAINT ck_media_files_ck_media_files_duration_ms CHECK (
        duration_ms IS NULL OR duration_ms >= 0
    ),
    CONSTRAINT ck_media_files_ck_media_files_mime_type CHECK (
        mime_type IN (
            'image/png', 'image/jpeg', 'image/webp', 'video/mp4',
            'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac',
            'audio/ogg', 'audio/flac'
        )
    )
)
"""

_MEDIA_FILES_V5_INDEXES = (
    "CREATE INDEX ix_media_files_user_id_created_at "
    "ON media_files (user_id, created_at)",
    "CREATE INDEX ix_media_files_storage_name "
    "ON media_files (storage_name)",
    "CREATE INDEX ix_media_files_user_id_deleted_at "
    "ON media_files (user_id, deleted_at)",
)


class MediaStoreError(RuntimeError):
    """The companion database cannot be opened or is from another library."""


@dataclass(frozen=True, slots=True)
class MediaSchemaState:
    newly_created: bool
    had_metadata: bool


@dataclass(frozen=True, slots=True)
class MediaStore:
    """The companion database connection, its file path, and optional blob root."""

    engine: Engine
    session_factory: sessionmaker[Session]
    library_path: Path | None
    blob_root: Path | None
    blob_store: MediaBlobStore | None
    owns_engine: bool
    # Deferred startup maintenance: delete unreferenced images and rewrite the
    # index. The desktop sidecar runs it after the backend reports ready.
    deferred_sweep: Callable[[], None] | None = None


def media_library_path_for(main_url: str) -> Path | None:
    """Derive ``<library-stem>.media.sqlite`` from a SQLite main URL."""
    parsed = make_url(main_url)
    if parsed.get_backend_name() != "sqlite":
        return None
    database = parsed.database
    if not database or database == ":memory:":
        return None
    library_path = Path(database).expanduser().resolve()
    return library_path.with_name(f"{library_path.stem}.media.sqlite")


def media_blob_root_for(media_path: Path) -> Path:
    """The live image folder, e.g. ``library.media`` for ``library.media.sqlite``."""
    return media_path.with_suffix("")


def resolve_media_database_url(main_url: str) -> tuple[str, Path | None]:
    """Return the media database URL and its file path for SQLite stores."""
    override = os.environ.get(MEDIA_DATABASE_ENV)
    if override:
        parsed = make_url(override)
        if parsed.get_backend_name() == "sqlite":
            database = parsed.database
            if database and database != ":memory:":
                return override, Path(database).expanduser().resolve()
        return override, None

    path = media_library_path_for(main_url)
    if path is None:
        return main_url, None
    return f"sqlite+pysqlite:///{path.as_posix()}", path


def read_library_id(engine: Engine) -> UUID | None:
    """Read the main library id, or ``None`` before the library is migrated."""
    try:
        with engine.connect() as connection:
            row = connection.execute(
                select(library_meta.c.library_id).limit(1)
            ).first()
    except (OperationalError, ProgrammingError):
        return None
    return None if row is None else row[0]


def _ensure_storage_name_column(engine: Engine) -> None:
    """Add the column to a pre-existing hosted table created by ``create_all``."""
    columns = {column["name"] for column in inspect(engine).get_columns("media_files")}
    if "storage_name" in columns:
        return
    with engine.begin() as connection:
        connection.execute(
            text("ALTER TABLE media_files ADD COLUMN storage_name VARCHAR(255)")
        )
        connection.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_media_files_storage_name "
                "ON media_files (storage_name)"
            )
        )


def _ensure_deleted_at_column(engine: Engine) -> None:
    """Add the recycle-bin timestamp to a pre-existing media table."""
    columns = {column["name"] for column in inspect(engine).get_columns("media_files")}
    if "deleted_at" in columns:
        return
    timestamp = (
        "TIMESTAMP WITH TIME ZONE"
        if engine.dialect.name == "postgresql"
        else "DATETIME"
    )
    with engine.begin() as connection:
        connection.execute(
            text(f"ALTER TABLE media_files ADD COLUMN deleted_at {timestamp}")
        )
        connection.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_media_files_user_id_deleted_at "
                "ON media_files (user_id, deleted_at)"
            )
        )


def _ensure_description_column(engine: Engine) -> None:
    """Add the free-text media description to a pre-existing media table."""
    columns = {column["name"] for column in inspect(engine).get_columns("media_files")}
    if "description" in columns:
        return
    with engine.begin() as connection:
        connection.execute(
            text("ALTER TABLE media_files ADD COLUMN description TEXT")
        )


def _sqlite_media_table_sql(engine: Engine) -> str:
    with engine.connect() as connection:
        row = connection.execute(
            text(
                "SELECT sql FROM sqlite_master "
                "WHERE type = 'table' AND name = 'media_files'"
            )
        ).first()
    return "" if row is None or row[0] is None else str(row[0])


def _upgrade_sqlite_media_files(engine: Engine) -> None:
    table_sql = _sqlite_media_table_sql(engine)
    if "video/mp4" in table_sql and "duration_ms" in table_sql:
        return
    raw = engine.raw_connection()
    try:
        driver = raw.driver_connection
        if driver is None:  # pragma: no cover - a live connection always has one
            raise MediaStoreError("The media database could not be opened.")
        _rebuild_sqlite_media_files(driver)
    finally:
        raw.close()


def _upgrade_postgres_media_files(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(
            text("ALTER TABLE media_files ALTER COLUMN width DROP NOT NULL")
        )
        connection.execute(
            text("ALTER TABLE media_files ALTER COLUMN height DROP NOT NULL")
        )
        connection.execute(
            text(
                "ALTER TABLE media_files "
                "ADD COLUMN IF NOT EXISTS duration_ms INTEGER"
            )
        )
        for name in (
            "ck_media_files_ck_media_files_dimensions",
            "ck_media_files_ck_media_files_duration_ms",
            "ck_media_files_ck_media_files_mime_type",
        ):
            connection.execute(
                text(f"ALTER TABLE media_files DROP CONSTRAINT IF EXISTS {name}")
            )
        connection.execute(
            text(
                "ALTER TABLE media_files ADD CONSTRAINT "
                "ck_media_files_ck_media_files_dimensions CHECK "
                "((width IS NULL AND height IS NULL) "
                "OR (width > 0 AND height > 0))"
            )
        )
        connection.execute(
            text(
                "ALTER TABLE media_files ADD CONSTRAINT "
                "ck_media_files_ck_media_files_duration_ms CHECK "
                "(duration_ms IS NULL OR duration_ms >= 0)"
            )
        )
        connection.execute(
            text(
                "ALTER TABLE media_files ADD CONSTRAINT "
                "ck_media_files_ck_media_files_mime_type CHECK "
                "(mime_type IN ('image/png', 'image/jpeg', 'image/webp', "
                "'video/mp4', 'audio/mpeg', 'audio/wav', 'audio/mp4', "
                "'audio/aac', 'audio/ogg', 'audio/flac'))"
            )
        )


def _upgrade_media_files_table(engine: Engine) -> None:
    if engine.dialect.name == "sqlite":
        _upgrade_sqlite_media_files(engine)
    else:
        _upgrade_postgres_media_files(engine)


def ensure_media_schema(
    engine: Engine,
    session_factory: sessionmaker[Session],
    clock: Clock,
    *,
    library_id: UUID | None,
    blob_store: MediaBlobStore | None = None,
) -> MediaSchemaState:
    """Create the companion tables and enforce its schema/library identity."""
    existing_tables = set(inspect(engine).get_table_names())
    had_table = "media_meta" in existing_tables
    media_metadata.create_all(engine)
    if blob_store is None:
        _ensure_storage_name_column(engine)
    _ensure_deleted_at_column(engine)
    _ensure_description_column(engine)

    with session_factory() as session:
        row = session.execute(select(media_meta)).mappings().first()
        if row is None:
            session.execute(
                media_meta.insert().values(
                    id=1,
                    schema_version=MEDIA_SCHEMA_VERSION,
                    library_id=library_id,
                    created_at=clock.now_utc(),
                )
            )
            session.commit()
            return MediaSchemaState(
                newly_created=not had_table,
                had_metadata=False,
            )
        version = int(row["schema_version"])
        stored_library = row["library_id"]

    if version > MEDIA_SCHEMA_VERSION:
        raise MediaStoreError(
            "The media library uses schema version "
            f"{version}; this app supports {MEDIA_SCHEMA_VERSION}."
        )
    if blob_store is not None and version < MEDIA_BLOB_SCHEMA_VERSION:
        raise MediaStoreError(
            "The media library could not be upgraded; restore it from a "
            "backup or reinstall the app."
        )
    if (
        library_id is not None
        and stored_library is not None
        and stored_library != library_id
    ):
        raise MediaStoreError(
            "The media library belongs to a different library; "
            "move or remove the companion file before opening this library."
        )
    if version < MEDIA_SCHEMA_VERSION:
        _upgrade_media_files_table(engine)

    with session_factory() as session:
        if stored_library is None and library_id is not None:
            session.execute(
                media_meta.update()
                .where(media_meta.c.id == 1)
                .values(library_id=library_id)
            )
        if version < MEDIA_SCHEMA_VERSION:
            session.execute(
                media_meta.update()
                .where(media_meta.c.id == 1)
                .values(schema_version=MEDIA_SCHEMA_VERSION)
            )
        session.commit()
    return MediaSchemaState(newly_created=False, had_metadata=True)


def _same_library_id(left: object, right: object) -> bool:
    if left is None or right is None:
        return True
    try:
        return UUID(str(left)).hex == UUID(str(right)).hex
    except (TypeError, ValueError):
        return str(left) == str(right)


def _read_companion_meta(path: Path) -> tuple[int, str | None] | None:
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(
            f"{path.resolve().as_uri()}?mode=ro", uri=True, timeout=5
        )
        row = connection.execute(
            "SELECT schema_version, library_id FROM media_meta LIMIT 1"
        ).fetchone()
    except (sqlite3.Error, OSError):
        return None
    finally:
        if connection is not None:
            connection.close()
    if row is None:
        return None
    try:
        return int(row[0]), None if row[1] is None else str(row[1])
    except (TypeError, ValueError):
        return None


def _sidecar(path: Path, suffix: str) -> Path:
    return Path(f"{path}-{suffix}")


def _checkpoint_and_close(path: Path) -> None:
    if not path.is_file():
        return
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(path)
        connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except sqlite3.Error:
        pass
    finally:
        if connection is not None:
            connection.close()


def _move_with_sidecars(source: Path, target: Path) -> None:
    os.replace(source, target)
    for suffix in ("wal", "shm"):
        sidecar = _sidecar(source, suffix)
        if sidecar.exists():
            os.replace(sidecar, _sidecar(target, suffix))


def _unique_backup_path(path: Path) -> Path:
    base = path.with_name(path.name + ".pre-v2")
    if not base.exists() and not _sidecar(base, "wal").exists():
        return base
    stamp = time.strftime("%Y%m%d-%H%M%S")
    return path.with_name(f"{path.name}.pre-v2-{stamp}")


def _parse_moment(value: object, fallback: datetime) -> datetime:
    if not isinstance(value, str):
        return fallback
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return fallback
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC)


def merge_manifest_rows(
    rows: list[dict[str, object]],
) -> list[dict[str, object]]:
    """Deduplicate manifest rows by media id, preferring the first occurrence."""
    merged: dict[str, dict[str, object]] = {}
    for row in rows:
        key = str(row["media_id"])
        merged.setdefault(key, row)
    return list(merged.values())


def _media_table_sql(connection: sqlite3.Connection) -> str:
    row = connection.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'media_files'"
    ).fetchone()
    return "" if row is None or row[0] is None else str(row[0])


def _rebuild_sqlite_media_files(connection: sqlite3.Connection) -> None:
    """Rewrite ``media_files`` with the version 5 columns and constraints."""
    columns = {
        str(row[1]) for row in connection.execute("PRAGMA table_info(media_files)")
    }
    required = {
        "media_id",
        "user_id",
        "sha256",
        "mime_type",
        "original_name",
        "byte_size",
        "width",
        "height",
        "created_at",
        "storage_name",
    }
    if not required <= columns:
        raise MediaStoreError("The media table is missing required columns.")

    connection.execute("BEGIN IMMEDIATE")
    try:
        table_sql = _media_table_sql(connection)
        if "video/mp4" in table_sql and "duration_ms" in table_sql:
            connection.execute(
                "UPDATE media_meta SET schema_version = ?",
                (MEDIA_SCHEMA_VERSION,),
            )
            connection.commit()
            return
        duration = "duration_ms" if "duration_ms" in columns else "NULL"
        deleted = "deleted_at" if "deleted_at" in columns else "NULL"
        content = "content" if "content" in columns else "NULL"
        connection.execute("ALTER TABLE media_files RENAME TO media_files_v4")
        connection.execute(_MEDIA_FILES_V5_DDL)
        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, byte_size, width, height, duration_ms, content, "
            "storage_name, created_at, deleted_at) "
            "SELECT media_id, user_id, sha256, mime_type, original_name, "
            f"byte_size, width, height, {duration}, {content}, storage_name, "
            f"created_at, {deleted} FROM media_files_v4"
        )
        connection.execute("DROP TABLE media_files_v4")
        for statement in _MEDIA_FILES_V5_INDEXES:
            connection.execute(statement)
        integrity = connection.execute("PRAGMA integrity_check").fetchone()
        if integrity is None or str(integrity[0]).lower() != "ok":
            raise MediaStoreError("The upgraded media database failed its check.")
        connection.execute(
            "UPDATE media_meta SET schema_version = ?",
            (MEDIA_SCHEMA_VERSION,),
        )
        connection.commit()
    except BaseException:
        connection.rollback()
        raise


def _rebuild_media_files_to_v5(path: Path, library_id: UUID | None) -> None:
    """Upgrade a version 2-4 companion file in place, atomically."""
    meta = _read_companion_meta(path)
    if meta is None:
        return
    version, stored_library = meta
    if version >= MEDIA_SCHEMA_VERSION:
        return
    if not _same_library_id(library_id, stored_library):
        raise MediaStoreError("The media library belongs to a different library.")
    _checkpoint_and_close(path)
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(path, timeout=15)
        connection.execute("PRAGMA busy_timeout = 10000")
        connection.execute("PRAGMA foreign_keys = OFF")
        _rebuild_sqlite_media_files(connection)
    except sqlite3.Error as exc:
        raise MediaStoreError(
            f"The media library could not be upgraded: {exc}"
        ) from exc
    finally:
        if connection is not None:
            connection.close()


def _migrate_v1(
    path: Path,
    blob_store: MediaBlobStore,
    clock: Clock,
    library_id: UUID | None,
) -> None:
    meta = _read_companion_meta(path)
    if meta is None:
        return
    version, stored_library = meta
    if version >= MEDIA_SCHEMA_VERSION:
        return
    if version != 1:
        raise MediaStoreError(f"Unsupported media schema version {version}.")
    if not _same_library_id(library_id, stored_library):
        raise MediaStoreError(
            "The media library belongs to a different library."
        )

    size = path.stat().st_size
    free = shutil.disk_usage(path.parent).free
    required = int(size * 1.2) + 64 * 1024 * 1024
    if free < required:
        raise MediaStoreError(
            "Not enough free disk space to upgrade the media library "
            f"(need about {required // (1024 * 1024)} MB, have "
            f"{free // (1024 * 1024)} MB)."
        )

    temporary = path.with_name(f"{path.stem}.v2.sqlite")
    marker = path.with_name(path.name + MIGRATION_MARKER_SUFFIX)
    temporary.unlink(missing_ok=True)
    _sidecar(temporary, "wal").unlink(missing_ok=True)
    _sidecar(temporary, "shm").unlink(missing_ok=True)
    _checkpoint_and_close(path)

    temp_engine: Engine | None = None
    temp_session: sessionmaker[Session] | None = None
    old: sqlite3.Connection | None = None
    new: sqlite3.Connection | None = None
    pre: Path | None = None
    try:
        temp_engine = create_db_engine(f"sqlite+pysqlite:///{temporary.as_posix()}")
        temp_session = create_session_factory(temp_engine)
        media_metadata.create_all(temp_engine)
        now = clock.now_utc()
        with temp_session() as session:
            session.execute(
                media_meta.insert().values(
                    id=1,
                    schema_version=MEDIA_SCHEMA_VERSION,
                    library_id=library_id,
                    created_at=now,
                )
            )
            session.commit()

        old = sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True, timeout=10)
        old.row_factory = sqlite3.Row
        new = sqlite3.connect(temporary)
        taken: set[str] = set()
        rows = old.execute(
            "SELECT media_id, user_id, sha256, mime_type, original_name, "
            "byte_size, width, height, content, created_at FROM media_files"
        )
        copied = 0
        for row in rows:
            content = row["content"]
            if not isinstance(content, bytes):
                raise MediaStoreError(
                    f"Media row {row['media_id']} has no image content."
                )
            sha256 = hashlib.sha256(content).hexdigest()
            if sha256 != str(row["sha256"]).lower():
                raise MediaStoreError(
                    f"Media row {row['media_id']} failed its hash check."
                )
            created_at = _parse_moment(row["created_at"], now)
            base = base_storage_name(
                created_at,
                row["original_name"],
                str(row["mime_type"]),
            )
            number = 1
            storage_name = base
            while (
                storage_name in taken
                or blob_store.exists(storage_name)
            ):
                number += 1
                storage_name = with_collision(base, number)
            taken.add(storage_name)
            blob_store.write(storage_name, content)
            new.execute(
                "INSERT INTO media_files (media_id, user_id, sha256, "
                "mime_type, original_name, byte_size, width, height, "
                "content, storage_name, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)",
                (
                    row["media_id"],
                    row["user_id"],
                    sha256,
                    row["mime_type"],
                    row["original_name"],
                    row["byte_size"],
                    row["width"],
                    row["height"],
                    storage_name,
                    row["created_at"],
                ),
            )
            copied += 1
            if copied % 200 == 0:
                new.commit()
        new.commit()
        expected = old.execute("SELECT COUNT(*) FROM media_files").fetchone()[0]
        actual = new.execute("SELECT COUNT(*) FROM media_files").fetchone()[0]
        if int(expected) != int(actual):
            raise MediaStoreError(
                "The media upgrade did not copy every metadata row."
            )
        integrity = new.execute("PRAGMA integrity_check").fetchone()
        if integrity is None or str(integrity[0]).lower() != "ok":
            raise MediaStoreError("The upgraded media database failed its check.")
        new.close()
        new = None
        old.close()
        old = None
        temp_engine.dispose()
        temp_engine = None

        _write_index_from_database(temporary, blob_store)

        marker.write_text(
            json.dumps(
                {
                    "state": "swapping",
                    "live": str(path),
                    "temporary": str(temporary),
                }
            ),
            encoding="utf-8",
        )
        pre = _unique_backup_path(path)
        _move_with_sidecars(path, pre)
        _move_with_sidecars(temporary, path)
        marker.unlink(missing_ok=True)
        logger.info("Upgraded the media library; the old database is at %s", pre)
    except Exception:
        if new is not None:
            new.close()
        if old is not None:
            old.close()
        if temp_engine is not None:
            temp_engine.dispose()
        temporary.unlink(missing_ok=True)
        _sidecar(temporary, "wal").unlink(missing_ok=True)
        _sidecar(temporary, "shm").unlink(missing_ok=True)
        if pre is not None and pre.exists() and not path.exists():
            _move_with_sidecars(pre, path)
        marker.unlink(missing_ok=True)
        raise


def _write_index_from_database(path: Path, blob_store: MediaBlobStore) -> None:
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(
            f"{path.as_uri()}?mode=ro", uri=True, timeout=5
        )
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            "SELECT media_id, created_at, original_name, storage_name, "
            "sha256, byte_size, width, height, deleted_at FROM media_files "
            "WHERE storage_name IS NOT NULL ORDER BY created_at, media_id"
        ).fetchall()
    finally:
        if connection is not None:
            connection.close()
    blob_store.write_index(
        [
            MediaIndexRow(
                created_at=_parse_moment(row["created_at"], datetime.now(UTC)),
                original_name=row["original_name"],
                storage_name=row["storage_name"],
                sha256=row["sha256"],
                byte_size=row["byte_size"],
                width=row["width"],
                height=row["height"],
                media_id=UUID(str(row["media_id"])),
                deleted_at=(
                    _parse_moment(row["deleted_at"], datetime.now(UTC))
                    if row["deleted_at"] is not None
                    else None
                ),
            )
            for row in rows
        ]
    )


def _recover_interrupted_companion(path: Path) -> None:
    marker = path.with_name(path.name + MIGRATION_MARKER_SUFFIX)
    temporary = path.with_name(f"{path.stem}.v2.sqlite")
    if path.exists():
        if temporary.exists():
            temporary.unlink(missing_ok=True)
            _sidecar(temporary, "wal").unlink(missing_ok=True)
            _sidecar(temporary, "shm").unlink(missing_ok=True)
        marker.unlink(missing_ok=True)
        return

    candidates = sorted(path.parent.glob(f"{path.name}.pre-v2*"))
    pre: Path | None = candidates[0] if candidates else None
    if pre is None or not pre.is_file():
        return
    if temporary.is_file():
        meta = _read_companion_meta(temporary)
        if (
            meta is not None
            and MEDIA_BLOB_SCHEMA_VERSION <= meta[0] <= MEDIA_SCHEMA_VERSION
        ):
            _move_with_sidecars(temporary, path)
            marker.unlink(missing_ok=True)
            return
    _move_with_sidecars(pre, path)
    marker.unlink(missing_ok=True)


def migrate_companion_if_needed(
    path: Path,
    blob_store: MediaBlobStore,
    clock: Clock,
    *,
    library_id: UUID | None,
) -> None:
    """Run the v1 BLOB -> current-schema file migration before the engine opens."""
    _recover_interrupted_companion(path)
    if not path.is_file():
        return
    meta = _read_companion_meta(path)
    if meta is None:
        return
    version, stored_library = meta
    if version > MEDIA_SCHEMA_VERSION:
        raise MediaStoreError(
            "The media library uses schema version "
            f"{version}; this app supports {MEDIA_SCHEMA_VERSION}."
        )
    if version == MEDIA_SCHEMA_VERSION:
        return
    if version == 1:
        _migrate_v1(path, blob_store, clock, library_id)
        return
    if version == 5:
        _migrate_v5_to_v6(path)
        return
    # Versions 2-4 need a table rebuild: SQLite cannot relax NOT NULL or
    # replace a CHECK constraint in place, and version 5 adds duration_ms and
    # the video/audio MIME types.
    _rebuild_media_files_to_v5(path, library_id)


def _migrate_v5_to_v6(path: Path) -> None:
    """Add the media description column; no table rebuild is needed."""
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(str(path), timeout=10)
        columns = {
            row[1]
            for row in connection.execute("PRAGMA table_info(media_files)")
        }
        if "description" not in columns:
            connection.execute(
                "ALTER TABLE media_files ADD COLUMN description TEXT"
            )
        connection.execute(
            "UPDATE media_meta SET schema_version = ?",
            (MEDIA_SCHEMA_VERSION,),
        )
        connection.commit()
    except sqlite3.Error as exc:  # pragma: no cover - defensive
        raise MediaStoreError(
            f"The media library could not be upgraded: {exc}"
        ) from exc
    finally:
        if connection is not None:
            connection.close()


def _has_image_files(blob_store: MediaBlobStore) -> bool:
    if not blob_store.root.is_dir():
        return False
    for path in blob_store.root.rglob("*"):
        if path.is_symlink() or not path.is_file():
            continue
        if path.name.startswith(".") or path.name == "media-index.csv":
            continue
        return True
    return False


def _preflight_companion(path: Path, blob_store: MediaBlobStore) -> None:
    """Never create or trust an empty companion beside an existing image folder."""
    if not _has_image_files(blob_store):
        return
    meta = _read_companion_meta(path) if path.is_file() else None
    if meta is None:
        raise MediaStoreError(
            "The media database is missing or has no identity, but the image "
            "folder contains files. Restore the media database from a backup "
            "before opening this library."
        )


def _referenced_storage_names(
    session_factory: sessionmaker[Session],
) -> set[str]:
    with session_factory() as session:
        rows = session.execute(
            select(media_files.c.storage_name).where(
                media_files.c.storage_name.is_not(None)
            )
        ).all()
    return {row[0] for row in rows if row[0]}


def _referenced_storage_names_from_database(media_path: Path) -> set[str]:
    connection: sqlite3.Connection | None = None
    try:
        connection = sqlite3.connect(
            f"{media_path.as_uri()}?mode=ro", uri=True, timeout=5
        )
        rows = connection.execute(
            "SELECT storage_name FROM media_files "
            "WHERE storage_name IS NOT NULL"
        ).fetchall()
    finally:
        if connection is not None:
            connection.close()
    return {str(row[0]) for row in rows if row[0]}


def _validate_blobs(
    blob_store: MediaBlobStore,
    session_factory: sessionmaker[Session],
    *,
    newly_created: bool,
    had_metadata: bool,
    media_path: Path,
) -> Callable[[], None]:
    """Refuse an inconsistent media store, then return the deferred maintenance.

    The refusals and the empty-folder creation must stay on the startup path:
    they prevent the app from opening a library whose images do not match its
    media database. Deleting unreferenced images and rewriting the index are
    maintenance and may run after the backend reports ready.
    """
    referenced = _referenced_storage_names(session_factory)
    has_files = _has_image_files(blob_store)
    if not blob_store.root.exists():
        if referenced:
            raise MediaStoreError(
                "The media image folder is missing but the media database "
                "references images. Restore the media store from a backup."
            )
        blob_store.root.mkdir(parents=True, exist_ok=True)
    elif has_files and (newly_created or not had_metadata):
        raise MediaStoreError(
            "The media database is missing or was recreated, but the image "
            "folder still contains files. Restore the media database from a "
            "backup before opening this library."
        )
    elif not has_files and referenced:
        raise MediaStoreError(
            "The media image folder is empty but the media database "
            "references images. Restore the media store from a backup."
        )
    return lambda: _sweep_and_index_blobs(blob_store, media_path)


def _sweep_and_index_blobs(
    blob_store: MediaBlobStore,
    media_path: Path,
) -> None:
    """Delete unreferenced images and rewrite ``media-index.csv``.

    Uses a raw read-only connection so it never takes the application engine's
    ``BEGIN IMMEDIATE`` write lock while requests are being served.
    """
    with blob_store.lock:
        referenced = _referenced_storage_names_from_database(media_path)
        blob_store.sweep(referenced)
        try:
            _write_index_from_database(media_path, blob_store)
        except (OSError, sqlite3.Error):
            logger.warning("Could not write the media index", exc_info=True)


def build_media_store(
    main_url: str,
    main_engine: Engine,
    main_session_factory: sessionmaker[Session],
    clock: Clock,
    *,
    library_id: UUID | None,
    defer_sweep: bool = False,
) -> MediaStore:
    """Open (or reuse) the media database and ensure its schema.

    ``defer_sweep`` moves only the unreferenced-file sweep and index rewrite
    into ``MediaStore.deferred_sweep``; the consistency checks still run here.
    """
    media_url, path = resolve_media_database_url(main_url)
    blob_root: Path | None = None
    blob_store: MediaBlobStore | None = None
    if path is not None and media_url != main_url:
        blob_root = media_blob_root_for(path)
        blob_store = MediaBlobStore(blob_root)
        _preflight_companion(path, blob_store)
        migrate_companion_if_needed(
            path,
            blob_store,
            clock,
            library_id=library_id,
        )
    if path is not None:
        path.parent.mkdir(parents=True, exist_ok=True)
    if media_url == main_url:
        store = MediaStore(
            engine=main_engine,
            session_factory=main_session_factory,
            library_path=path,
            blob_root=None,
            blob_store=None,
            owns_engine=False,
        )
    else:
        engine = create_db_engine(media_url)
        store = MediaStore(
            engine=engine,
            session_factory=create_session_factory(engine),
            library_path=path,
            blob_root=blob_root,
            blob_store=blob_store,
            owns_engine=True,
        )
    state = ensure_media_schema(
        store.engine,
        store.session_factory,
        clock,
        library_id=library_id,
        blob_store=blob_store,
    )
    if blob_store is not None:
        if path is None:  # pragma: no cover - blob_store implies a companion path
            raise MediaStoreError("The media image folder has no database path.")
        maintenance = _validate_blobs(
            blob_store,
            store.session_factory,
            newly_created=state.newly_created,
            had_metadata=state.had_metadata,
            media_path=path,
        )
        if defer_sweep:
            store = replace(store, deferred_sweep=maintenance)
        else:
            maintenance()
    return store
