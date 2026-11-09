"""Desktop sidecar migration, schema preflight, and socket helpers."""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

import pytest
from alembic import command

from fsrs_cards_api import desktop
from fsrs_cards_api.modules.maintenance.errors import BackupError
from tests.support import alembic_config, sqlite_url


def test_migrations_dir_resolves_in_source_tree() -> None:
    assert (desktop.migrations_dir() / "env.py").is_file()


def test_migrate_creates_the_expected_schema_version(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    assert desktop.read_schema_version(url) is None

    desktop.migrate(url)

    assert desktop.read_schema_version(url) == desktop.EXPECTED_SCHEMA_VERSION
    assert desktop.EXPECTED_SCHEMA_VERSION == 36


def test_migrate_ignores_an_inherited_database_url(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    target = sqlite_url(tmp_path / "target.sqlite")
    inherited = sqlite_url(tmp_path / "inherited.sqlite")
    monkeypatch.setenv("DATABASE_URL", inherited)

    desktop.migrate(target)

    assert desktop.read_schema_version(target) == desktop.EXPECTED_SCHEMA_VERSION
    assert not (tmp_path / "inherited.sqlite").exists()
    assert os.environ["DATABASE_URL"] == inherited


def test_newer_library_schema_is_refused(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "newer.sqlite")
    connection = sqlite3.connect(tmp_path / "newer.sqlite")
    try:
        connection.execute("CREATE TABLE library_meta (schema_version INTEGER)")
        connection.execute("INSERT INTO library_meta (schema_version) VALUES (99)")
        connection.commit()
    finally:
        connection.close()

    assert desktop.read_schema_version(url) == 99
    with pytest.raises(RuntimeError, match="newer than this app supports"):
        desktop.assert_supported_schema(url)


def test_bind_socket_uses_an_ephemeral_port() -> None:
    sock = desktop.bind_socket("127.0.0.1", 0)
    try:
        assert sock.getsockname()[1] > 0
    finally:
        sock.close()


def _older_library(tmp_path: Path) -> tuple[str, Path]:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    desktop.migrate(url)
    command.downgrade(alembic_config(url), "0007_auth")
    assert desktop.read_schema_version(url) == 7
    return url, path


def test_pre_migration_backup_is_created_for_an_older_library(
    tmp_path: Path,
) -> None:
    url, _path = _older_library(tmp_path)

    entry = desktop.backup_before_migration(url)

    assert entry is not None
    assert entry.reason == "pre-migration"
    assert (tmp_path / "backups" / entry.name).is_file()
    assert entry.schema_version == 7

    desktop.migrate(url)
    assert desktop.read_schema_version(url) == desktop.EXPECTED_SCHEMA_VERSION


def test_pre_migration_backup_pairs_the_media_companion(tmp_path: Path) -> None:
    url, path = _older_library(tmp_path)
    media = path.with_name("library.media.sqlite")
    connection = sqlite3.connect(media)
    try:
        connection.execute("CREATE TABLE media_probe (value TEXT)")
        connection.execute("INSERT INTO media_probe VALUES ('image')")
        connection.commit()
    finally:
        connection.close()

    entry = desktop.backup_before_migration(url)

    assert entry is not None
    assert entry.media_size_bytes is not None
    companion = path.parent / "backups" / (
        entry.name[: -len(".sqlite")] + ".media.sqlite"
    )
    assert companion.is_file()


def test_pre_migration_backup_failure_aborts_migration(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    url, _path = _older_library(tmp_path)

    def fail(self: object, reason: str) -> object:
        raise BackupError("disk full")

    monkeypatch.setattr(desktop.BackupService, "create", fail)
    with pytest.raises(RuntimeError, match="Refusing to migrate"):
        desktop.backup_before_migration(url)
    assert desktop.read_schema_version(url) == 7


def test_daily_backup_on_startup_is_limited(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    desktop.migrate(url)

    first = desktop.create_startup_daily_backup(url)
    assert first is not None
    assert first.reason == "daily"
    assert desktop.create_startup_daily_backup(url) is None


def test_missing_library_needs_no_backup(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "missing.sqlite")
    assert desktop.backup_before_migration(url) is None
    assert desktop.create_startup_daily_backup(url) is None


def test_current_library_needs_no_pre_migration_backup(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    desktop.migrate(url)
    assert desktop.backup_before_migration(url) is None
