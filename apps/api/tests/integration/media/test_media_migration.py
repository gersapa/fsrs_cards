"""Companion media schema 1 -> 2 migration and blob storage."""

from __future__ import annotations

import hashlib
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import pytest
from fsrs_core.kernel.clock import SystemClock

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.media.blobs import MediaBlobStore
from fsrs_cards_api.infrastructure.media.store import (
    MEDIA_SCHEMA_VERSION,
    MediaStoreError,
    media_blob_root_for,
    migrate_companion_if_needed,
)
from tests.support import PNG_1X1, sqlite_url, upgrade

NOW = "2026-11-10 09:00:00.000000"


def _library(tmp_path: Path) -> tuple[Path, str]:
    path = tmp_path / "library.sqlite"
    upgrade(sqlite_url(path))
    connection = sqlite3.connect(path)
    try:
        row = connection.execute("SELECT library_id FROM library_meta").fetchone()
    finally:
        connection.close()
    assert row is not None
    return path, str(row[0])


def _add_local_user(path: Path) -> str:
    user_id = uuid4().hex
    connection = sqlite3.connect(path)
    try:
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, NOW, NOW),
        )
        connection.commit()
    finally:
        connection.close()
    return user_id


def _v1_media(
    path: Path,
    library_id: str,
    rows: list[tuple[str, bytes, str]],
    *,
    user_id: str | None = None,
) -> None:
    connection = sqlite3.connect(path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, 1, ?, ?)",
            (library_id, NOW),
        )
        connection.execute(
            "CREATE TABLE media_files (media_id TEXT PRIMARY KEY, user_id TEXT, "
            "sha256 TEXT, mime_type TEXT, original_name TEXT, byte_size INTEGER, "
            "width INTEGER, height INTEGER, content BLOB NOT NULL, created_at TEXT)"
        )
        for sha, data, name in rows:
            connection.execute(
                "INSERT INTO media_files VALUES (?, ?, ?, 'image/png', ?, ?, "
                "1, 1, ?, ?)",
                (
                    uuid4().hex,
                    user_id or uuid4().hex,
                    sha,
                    name,
                    len(data),
                    data,
                    NOW,
                ),
            )
        connection.commit()
    finally:
        connection.close()


def test_v1_companion_migrates_to_friendly_blob_files(tmp_path: Path) -> None:
    _library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    sha = hashlib.sha256(PNG_1X1).hexdigest()
    _v1_media(media_path, library_id, [(sha, PNG_1X1, "Heart Chambers.png")])
    blob_store = MediaBlobStore(media_blob_root_for(media_path))

    migrate_companion_if_needed(
        media_path,
        blob_store,
        SystemClock(),
        library_id=None,
    )

    connection = sqlite3.connect(media_path)
    try:
        assert connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone() == (MEDIA_SCHEMA_VERSION,)
        assert "deleted_at" in {
            column[1]
            for column in connection.execute("PRAGMA table_info(media_files)")
        }
        row = connection.execute(
            "SELECT storage_name, content FROM media_files"
        ).fetchone()
    finally:
        connection.close()
    assert row is not None
    storage_name, content = row
    assert content is None
    assert storage_name == "2026/11/20261110-Heart Chambers.png"
    assert (blob_store.root / storage_name).read_bytes() == PNG_1X1
    assert (tmp_path / "library.media.sqlite.pre-v2").is_file()
    assert (blob_store.root / "media-index.csv").is_file()


def test_hash_mismatch_aborts_and_keeps_the_original(tmp_path: Path) -> None:
    _library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    _v1_media(
        media_path,
        library_id,
        [("0" * 64, PNG_1X1, "broken.png")],
    )
    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    original = media_path.read_bytes()

    with pytest.raises(MediaStoreError, match="hash"):
        migrate_companion_if_needed(
            media_path,
            blob_store,
            SystemClock(),
            library_id=None,
        )

    assert media_path.read_bytes() == original
    connection = sqlite3.connect(media_path)
    try:
        assert connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone() == (1,)
    finally:
        connection.close()


def test_build_context_migrates_a_v1_companion(tmp_path: Path) -> None:
    library_path, library_id = _library(tmp_path)
    local_user = _add_local_user(library_path)
    media_path = tmp_path / "library.media.sqlite"
    sha = hashlib.sha256(PNG_1X1).hexdigest()
    _v1_media(
        media_path,
        library_id,
        [(sha, PNG_1X1, "pixel.png")],
        user_id=local_user,
    )

    context = create_app_context(
        database_url=sqlite_url(library_path),
        environment="test",
    )
    try:
        user = context.local_profile_id()
        records = context.media_service.list_media(user)
        assert len(records.items) == 1
        record = context.media_service.get_content(user, records.items[0].media_id)
        assert record.content == PNG_1X1
        assert context.media_store.blob_root is not None
        assert context.media_store.blob_root.is_dir()
    finally:
        context.dispose()


def test_valid_empty_companion_sweeps_old_unreferenced_files(
    tmp_path: Path,
) -> None:
    _library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    # Valid metadata but no rows; a non-empty blob root must not be swept.
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, 2, ?, ?)",
            (library_id, NOW),
        )
        connection.execute(
            "CREATE TABLE media_files (media_id TEXT PRIMARY KEY, user_id TEXT, "
            "sha256 TEXT, mime_type TEXT, original_name TEXT, byte_size INTEGER, "
            "width INTEGER, height INTEGER, content BLOB, storage_name TEXT, "
            "created_at TEXT)"
        )
        connection.commit()
    finally:
        connection.close()
    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    blob_store.write("2026/11/20261110-old.png", PNG_1X1)
    old_mtime = datetime(2026, 1, 1, tzinfo=UTC).timestamp()

    import os

    os.utime(blob_store.root / "2026/11/20261110-old.png", (old_mtime, old_mtime))

    # A valid companion with zero rows is trusted; the file survives the grace
    # window only if it is recent, so make it old and confirm it is removed.
    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    main_url = sqlite_url(_library_path)
    engine = create_db_engine(main_url)
    try:
        store = build_media_store(
            main_url,
            engine,
            create_session_factory(engine),
            SystemClock(),
            library_id=None,
        )
        assert store.blob_root is not None
        assert not (store.blob_root / "2026/11/20261110-old.png").exists()
    finally:
        engine.dispose()


def _empty_companion(media_path: Path, library_id: str) -> None:
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, 2, ?, ?)",
            (library_id, NOW),
        )
        connection.execute(
            "CREATE TABLE media_files (media_id TEXT PRIMARY KEY, user_id TEXT, "
            "sha256 TEXT, mime_type TEXT, original_name TEXT, byte_size INTEGER, "
            "width INTEGER, height INTEGER, content BLOB, storage_name TEXT, "
            "created_at TEXT)"
        )
        connection.commit()
    finally:
        connection.close()


def test_deferred_sweep_waits_for_the_caller(tmp_path: Path) -> None:
    import os

    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    _empty_companion(media_path, library_id)
    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    stored = blob_store.write("2026/11/20261110-old.png", PNG_1X1)
    old_mtime = datetime(2026, 1, 1, tzinfo=UTC).timestamp()
    os.utime(stored, (old_mtime, old_mtime))

    main_url = sqlite_url(library_path)
    engine = create_db_engine(main_url)
    try:
        store = build_media_store(
            main_url,
            engine,
            create_session_factory(engine),
            SystemClock(),
            library_id=None,
            defer_sweep=True,
        )
        assert store.deferred_sweep is not None
        assert stored.exists()
        store.deferred_sweep()
        assert not stored.exists()
    finally:
        engine.dispose()


def test_deferred_sweep_keeps_refusals_synchronous(
    tmp_path: Path,
) -> None:
    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    library_path, _library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_files (media_id TEXT PRIMARY KEY)"
        )
        connection.commit()
    finally:
        connection.close()
    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    blob_store.write("2026/11/20261110-orphan.png", PNG_1X1)

    engine = create_db_engine(sqlite_url(library_path))
    try:
        with pytest.raises(MediaStoreError, match="identity"):
            build_media_store(
                sqlite_url(library_path),
                engine,
                create_session_factory(engine),
                SystemClock(),
                library_id=None,
                defer_sweep=True,
            )
    finally:
        engine.dispose()
    assert blob_store.exists("2026/11/20261110-orphan.png")


def test_identityless_companion_with_files_refuses_to_open(
    tmp_path: Path,
) -> None:
    library_path, _library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_files (media_id TEXT PRIMARY KEY)"
        )
        connection.commit()
    finally:
        connection.close()
    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    blob_store.write("2026/11/20261110-orphan.png", PNG_1X1)

    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    main_url = sqlite_url(library_path)
    engine = create_db_engine(main_url)
    try:
        with pytest.raises(MediaStoreError, match="identity"):
            build_media_store(
                main_url,
                engine,
                create_session_factory(engine),
                SystemClock(),
                library_id=None,
            )
    finally:
        engine.dispose()
    connection = sqlite3.connect(media_path)
    try:
        tables = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
    finally:
        connection.close()
    assert "media_meta" not in tables
    assert blob_store.exists("2026/11/20261110-orphan.png")


def test_empty_image_root_with_media_rows_refuses_to_open(
    tmp_path: Path,
) -> None:
    library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, 2, ?, ?)",
            (library_id, NOW),
        )
        connection.execute(
            "CREATE TABLE media_files (media_id TEXT PRIMARY KEY, user_id TEXT, "
            "sha256 TEXT, mime_type TEXT, original_name TEXT, byte_size INTEGER, "
            "width INTEGER, height INTEGER, content BLOB, storage_name TEXT, "
            "created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_files VALUES (?, ?, ?, 'image/png', 'pixel.png', "
            "1, 1, 1, NULL, '2026/11/20261110-pixel.png', ?)",
            (uuid4().hex, uuid4().hex, "0" * 64, NOW),
        )
        connection.commit()
    finally:
        connection.close()
    MediaBlobStore(media_blob_root_for(media_path)).root.mkdir(parents=True)

    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    main_url = sqlite_url(library_path)
    engine = create_db_engine(main_url)
    try:
        with pytest.raises(MediaStoreError, match="empty"):
            build_media_store(
                main_url,
                engine,
                create_session_factory(engine),
                SystemClock(),
                library_id=None,
            )
    finally:
        engine.dispose()


def test_new_companion_with_files_refuses_to_open(tmp_path: Path) -> None:
    _library_path, library_id = _library(tmp_path)
    blob_root = media_blob_root_for(tmp_path / "library.media.sqlite")
    blob_store = MediaBlobStore(blob_root)
    blob_store.write("2026/11/20261110-orphan.png", PNG_1X1)
    media_path = tmp_path / "library.media.sqlite"
    # No companion file at all, but the image folder is non-empty.
    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    main_url = sqlite_url(_library_path)
    engine = create_db_engine(main_url)
    try:
        with pytest.raises(MediaStoreError, match="image folder"):
            build_media_store(
                main_url,
                engine,
                create_session_factory(engine),
                SystemClock(),
                library_id=None,
            )
    finally:
        engine.dispose()
    assert not media_path.exists()
    assert blob_store.exists("2026/11/20261110-orphan.png")


def test_v2_companion_upgrades_to_schema_four_additively(
    tmp_path: Path,
) -> None:
    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    _empty_companion(media_path, library_id)
    storage_name = "2026/11/20261110-pixel.png"
    sha = hashlib.sha256(PNG_1X1).hexdigest()
    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    blob_store.write(storage_name, PNG_1X1)
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "INSERT INTO media_files VALUES (?, ?, ?, 'image/png', 'pixel.png', "
            "?, 1, 1, NULL, ?, ?)",
            (
                uuid4().hex,
                uuid4().hex,
                sha,
                len(PNG_1X1),
                storage_name,
                NOW,
            ),
        )
        connection.commit()
    finally:
        connection.close()

    main_url = sqlite_url(library_path)
    engine = create_db_engine(main_url)
    try:
        store = build_media_store(
            main_url,
            engine,
            create_session_factory(engine),
            SystemClock(),
            library_id=None,
        )
        assert store.blob_root is not None
    finally:
        engine.dispose()

    connection = sqlite3.connect(media_path)
    try:
        assert connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone() == (MEDIA_SCHEMA_VERSION,)
        tables = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
        assert "media_tags" in tables
        assert "deleted_at" in {
            column[1]
            for column in connection.execute("PRAGMA table_info(media_files)")
        }
    finally:
        connection.close()


def test_v3_companion_gains_the_deleted_at_column_additively(
    tmp_path: Path,
) -> None:
    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    _empty_companion(media_path, library_id)
    connection = sqlite3.connect(media_path)
    try:
        connection.execute("UPDATE media_meta SET schema_version = 3")
        connection.commit()
    finally:
        connection.close()

    main_url = sqlite_url(library_path)
    engine = create_db_engine(main_url)
    try:
        build_media_store(
            main_url,
            engine,
            create_session_factory(engine),
            SystemClock(),
            library_id=None,
        )
    finally:
        engine.dispose()

    connection = sqlite3.connect(media_path)
    try:
        assert connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone() == (MEDIA_SCHEMA_VERSION,)
        assert "deleted_at" in {
            column[1]
            for column in connection.execute("PRAGMA table_info(media_files)")
        }
    finally:
        connection.close()


def _v4_companion(media_path: Path, library_id: str) -> None:
    """A version 4 table: NOT NULL dimensions and the image-only MIME check."""
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, 4, ?, ?)",
            (library_id, NOW),
        )
        connection.execute(
            "CREATE TABLE media_files ("
            "media_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, "
            "sha256 TEXT NOT NULL, mime_type TEXT NOT NULL, "
            "original_name TEXT NOT NULL, byte_size INTEGER NOT NULL, "
            "width INTEGER NOT NULL, height INTEGER NOT NULL, "
            "content BLOB, storage_name TEXT, created_at TEXT NOT NULL, "
            "deleted_at TEXT, "
            "UNIQUE (user_id, sha256), "
            "CHECK (byte_size > 0), "
            "CHECK (width > 0 AND height > 0), "
            "CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp'))"
            ")"
        )
        connection.execute(
            "CREATE INDEX ix_media_files_user_id_created_at "
            "ON media_files (user_id, created_at)"
        )
        connection.execute(
            "CREATE INDEX ix_media_files_storage_name "
            "ON media_files (storage_name)"
        )
        connection.execute(
            "CREATE INDEX ix_media_files_user_id_deleted_at "
            "ON media_files (user_id, deleted_at)"
        )
        connection.commit()
    finally:
        connection.close()


def test_v4_companion_rebuilds_for_video_and_audio(tmp_path: Path) -> None:
    _library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    _v4_companion(media_path, library_id)
    sha = hashlib.sha256(PNG_1X1).hexdigest()
    media_id = uuid4().hex
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, byte_size, width, height, content, storage_name, "
            "created_at, deleted_at) VALUES (?, ?, ?, 'image/png', 'pixel.png', "
            "?, 1, 1, NULL, '2026/11/20261110-pixel.png', ?, ?)",
            (media_id, uuid4().hex, sha, len(PNG_1X1), NOW, NOW),
        )
        connection.commit()
    finally:
        connection.close()

    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    migrate_companion_if_needed(
        media_path,
        blob_store,
        SystemClock(),
        library_id=None,
    )

    connection = sqlite3.connect(media_path)
    try:
        assert connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone() == (MEDIA_SCHEMA_VERSION,)
        columns = {
            row[1]: row
            for row in connection.execute("PRAGMA table_info(media_files)")
        }
        assert "duration_ms" in columns
        assert columns["width"][3] == 0  # notnull flag
        assert columns["height"][3] == 0
        indexes = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'index'"
            )
        }
        assert {
            "ix_media_files_user_id_created_at",
            "ix_media_files_storage_name",
            "ix_media_files_user_id_deleted_at",
        } <= indexes
        row = connection.execute(
            "SELECT media_id, width, height, duration_ms, deleted_at "
            "FROM media_files"
        ).fetchone()
        assert row == (media_id, 1, 1, None, NOW)

        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, byte_size, width, height, duration_ms, content, "
            "storage_name, created_at, deleted_at) VALUES (?, ?, ?, 'video/mp4', "
            "'clip.mp4', 10, 1920, 1080, 5000, NULL, "
            "'2026/11/20261112-clip.mp4', ?, NULL)",
            (uuid4().hex, uuid4().hex, "a" * 64, NOW),
        )
        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, byte_size, width, height, duration_ms, content, "
            "storage_name, created_at, deleted_at) VALUES (?, ?, ?, 'audio/mpeg', "
            "'voice.mp3', 10, NULL, NULL, 1234, NULL, "
            "'2026/11/20261112-voice.mp3', ?, NULL)",
            (uuid4().hex, uuid4().hex, "b" * 64, NOW),
        )
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
                "original_name, byte_size, width, height, created_at) VALUES "
                "(?, ?, ?, 'audio/x-wav', 'raw.wav', 10, NULL, NULL, ?)",
                (uuid4().hex, uuid4().hex, "c" * 64, NOW),
            )
        connection.commit()
    finally:
        connection.close()


def _v5_companion(media_path: Path, library_id: str) -> None:
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, 5, ?, ?)",
            (library_id, NOW),
        )
        connection.execute(
            "CREATE TABLE media_files ("
            "media_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, "
            "sha256 TEXT NOT NULL, mime_type TEXT NOT NULL, "
            "original_name TEXT NOT NULL, byte_size INTEGER NOT NULL, "
            "width INTEGER, height INTEGER, duration_ms INTEGER, "
            "content BLOB, storage_name TEXT, created_at TEXT NOT NULL, "
            "deleted_at TEXT, "
            "UNIQUE (user_id, sha256), "
            "CHECK (byte_size > 0)"
            ")"
        )
        connection.commit()
    finally:
        connection.close()


def test_v5_companion_gains_description_additively(tmp_path: Path) -> None:
    _library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    _v5_companion(media_path, library_id)
    media_id = uuid4().hex
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, byte_size, width, height, duration_ms, content, "
            "storage_name, created_at, deleted_at) VALUES (?, ?, ?, "
            "'image/png', 'pixel.png', 1, 1, 1, NULL, NULL, "
            "'2026/11/20261110-pixel.png', ?, NULL)",
            (media_id, uuid4().hex, "a" * 64, NOW),
        )
        connection.commit()
    finally:
        connection.close()

    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    migrate_companion_if_needed(
        media_path,
        blob_store,
        SystemClock(),
        library_id=None,
    )

    connection = sqlite3.connect(media_path)
    try:
        assert connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone() == (MEDIA_SCHEMA_VERSION,)
        columns = {
            row[1]
            for row in connection.execute("PRAGMA table_info(media_files)")
        }
        assert "description" in columns
        row = connection.execute(
            "SELECT original_name, description FROM media_files"
        ).fetchone()
        assert row == ("pixel.png", None)
    finally:
        connection.close()


def _v6_companion(media_path: Path, library_id: str) -> None:
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, 6, ?, ?)",
            (library_id, NOW),
        )
        connection.execute(
            "CREATE TABLE media_files ("
            "media_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, "
            "sha256 TEXT NOT NULL, mime_type TEXT NOT NULL, "
            "original_name TEXT NOT NULL, description TEXT, "
            "byte_size INTEGER NOT NULL, width INTEGER, height INTEGER, "
            "duration_ms INTEGER, content BLOB, storage_name TEXT, "
            "created_at TEXT NOT NULL, deleted_at TEXT, "
            "UNIQUE (user_id, sha256), "
            "CHECK (byte_size > 0), "
            "CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', "
            "'video/mp4', 'audio/mpeg', 'audio/wav', 'audio/mp4', "
            "'audio/aac', 'audio/ogg', 'audio/flac'))"
            ")"
        )
        connection.commit()
    finally:
        connection.close()


def test_v6_companion_gains_svg_and_keeps_descriptions(tmp_path: Path) -> None:
    _library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    _v6_companion(media_path, library_id)
    media_id = uuid4().hex
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, description, byte_size, width, height, duration_ms, "
            "content, storage_name, created_at, deleted_at) VALUES (?, ?, ?, "
            "'image/png', 'pixel.png', 'kept', 1, 1, 1, NULL, NULL, "
            "'2026/11/20261110-pixel.png', ?, NULL)",
            (media_id, uuid4().hex, "a" * 64, NOW),
        )
        connection.commit()
    finally:
        connection.close()

    blob_store = MediaBlobStore(media_blob_root_for(media_path))
    migrate_companion_if_needed(
        media_path,
        blob_store,
        SystemClock(),
        library_id=None,
    )

    connection = sqlite3.connect(media_path)
    try:
        assert connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone() == (MEDIA_SCHEMA_VERSION,)
        assert connection.execute(
            "SELECT description FROM media_files WHERE media_id = ?",
            (media_id,),
        ).fetchone() == ("kept",)
        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, description, byte_size, width, height, duration_ms, "
            "content, storage_name, created_at, deleted_at) VALUES (?, ?, ?, "
            "'image/svg+xml', 'diagram.svg', NULL, 10, 320, 160, NULL, NULL, "
            "'2026/11/20261110-diagram.svg', ?, NULL)",
            (uuid4().hex, uuid4().hex, "b" * 64, NOW),
        )
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
                "original_name, byte_size, width, height, created_at) VALUES "
                "(?, ?, ?, 'image/tiff', 'scan.tiff', 10, 1, 1, ?)",
                (uuid4().hex, uuid4().hex, "c" * 64, NOW),
            )
        connection.commit()
    finally:
        connection.close()


def test_build_media_store_upgrades_the_v6_mime_check(tmp_path: Path) -> None:
    from fsrs_cards_api.infrastructure.database.engine import create_db_engine
    from fsrs_cards_api.infrastructure.database.session import (
        create_session_factory,
    )
    from fsrs_cards_api.infrastructure.media.store import build_media_store

    library_path, library_id = _library(tmp_path)
    media_path = tmp_path / "library.media.sqlite"
    _v6_companion(media_path, library_id)
    media_id = uuid4().hex
    storage_name = "2026/11/20261110-pixel.png"
    MediaBlobStore(media_blob_root_for(media_path)).write(
        storage_name, PNG_1X1
    )
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, description, byte_size, width, height, duration_ms, "
            "content, storage_name, created_at, deleted_at) VALUES (?, ?, ?, "
            "'image/png', 'pixel.png', 'kept', ?, 1, 1, NULL, NULL, ?, ?, NULL)",
            (
                media_id,
                uuid4().hex,
                hashlib.sha256(PNG_1X1).hexdigest(),
                len(PNG_1X1),
                storage_name,
                NOW,
            ),
        )
        connection.commit()
    finally:
        connection.close()

    main_url = sqlite_url(library_path)
    engine = create_db_engine(main_url)
    try:
        store = build_media_store(
            main_url,
            engine,
            create_session_factory(engine),
            SystemClock(),
            library_id=None,
        )
        assert store.blob_root is not None
    finally:
        engine.dispose()

    connection = sqlite3.connect(media_path)
    try:
        assert connection.execute(
            "SELECT schema_version FROM media_meta"
        ).fetchone() == (MEDIA_SCHEMA_VERSION,)
        assert connection.execute(
            "SELECT description FROM media_files WHERE media_id = ?",
            (media_id,),
        ).fetchone() == ("kept",)
        connection.execute(
            "INSERT INTO media_files (media_id, user_id, sha256, mime_type, "
            "original_name, byte_size, width, height, created_at) VALUES "
            "(?, ?, ?, 'image/svg+xml', 'diagram.svg', 10, 320, 160, ?)",
            (uuid4().hex, uuid4().hex, "b" * 64, NOW),
        )
        connection.commit()
    finally:
        connection.close()
