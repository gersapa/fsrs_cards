"""Online backup snapshots, naming, daily policy, and retention."""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from fsrs_cards_api.infrastructure.backup.service import (
    BackupService,
    media_backup_path,
)
from fsrs_cards_api.modules.maintenance.errors import BackupError
from tests.support import sqlite_url, upgrade


class MutableClock:
    def __init__(self, instant: datetime) -> None:
        self.instant = instant

    def now_utc(self) -> datetime:
        return self.instant

    def advance(self, delta: timedelta) -> None:
        self.instant += delta


START = datetime(2026, 10, 31, 9, 0, tzinfo=UTC)


def _library(tmp_path: Path) -> Path:
    path = tmp_path / "library" / "library.sqlite"
    upgrade(sqlite_url(path))
    return path


def test_backup_includes_committed_wal_data(tmp_path: Path) -> None:
    library = _library(tmp_path)
    connection = sqlite3.connect(library)
    try:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("CREATE TABLE wal_probe (value TEXT)")
        connection.execute("INSERT INTO wal_probe VALUES ('committed')")
        connection.commit()
    finally:
        connection.close()

    service = BackupService(library, MutableClock(START))
    entry = service.create("manual")

    assert entry.reason == "manual"
    assert entry.schema_version == 37
    assert entry.size_bytes > 0
    assert entry.name.startswith("library-20261031-090000-manual")
    assert entry.name.endswith(".sqlite")

    backup = sqlite3.connect(service.backup_dir / entry.name)
    try:
        assert backup.execute("SELECT value FROM wal_probe").fetchone() == ("committed",)
        assert (
            backup.execute("PRAGMA integrity_check").fetchone()[0].lower() == "ok"
        )
    finally:
        backup.close()


def test_listing_and_collision_suffix(tmp_path: Path) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)

    first = service.create("manual")
    second = service.create("manual")
    clock.advance(timedelta(minutes=1))
    third = service.create("pre-restore")

    assert first.name != second.name
    names = [entry.name for entry in service.list_backups()]
    assert names[0] == third.name
    assert second.name in names


def test_ensure_daily_once_per_24_hours(tmp_path: Path) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)

    created = service.ensure_daily()
    assert created is not None
    assert created.reason == "daily"

    clock.advance(timedelta(hours=1))
    assert service.ensure_daily() is None

    clock.advance(timedelta(hours=24))
    second = service.ensure_daily()
    assert second is not None
    assert second.name != created.name


def test_daily_retention_keeps_ten_and_other_reasons(tmp_path: Path) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock, daily_retention=3)

    for _ in range(4):
        service.create("daily")
        clock.advance(timedelta(minutes=1))
    manual = service.create("manual")
    pre_migration = service.create("pre-migration")
    pre_restore = service.create("pre-restore")

    service.prune_daily()

    daily = [entry for entry in service.list_backups() if entry.reason == "daily"]
    assert len(daily) == 3
    names = {entry.name for entry in service.list_backups()}
    assert {manual.name, pre_migration.name, pre_restore.name} <= names


def test_missing_library_and_bad_reason(tmp_path: Path) -> None:
    service = BackupService(tmp_path / "missing.sqlite", MutableClock(START))
    with pytest.raises(BackupError):
        service.create("manual")
    with pytest.raises(BackupError):
        service.create("unknown")


def test_unparseable_files_are_ignored(tmp_path: Path) -> None:
    library = _library(tmp_path)
    service = BackupService(library, MutableClock(START))
    service.backup_dir.mkdir(parents=True, exist_ok=True)
    (service.backup_dir / "notes.txt").write_text("not a backup", encoding="utf-8")
    (service.backup_dir / "library-20261031-090000-manual.sqlite.tmp").write_text(
        "partial", encoding="utf-8"
    )

    assert service.list_backups() == []


def _media_library(tmp_path: Path) -> Path:
    path = tmp_path / "library" / "library.media.sqlite"
    connection = sqlite3.connect(path)
    try:
        connection.execute("CREATE TABLE media_probe (value TEXT)")
        connection.execute("INSERT INTO media_probe VALUES ('image')")
        connection.commit()
    finally:
        connection.close()
    return path


def test_snapshot_pairs_the_media_companion(tmp_path: Path) -> None:
    library = _library(tmp_path)
    media = _media_library(tmp_path)
    service = BackupService(
        library,
        MutableClock(START),
        media_library_path=media,
    )

    entry = service.create("manual")

    media_backup = media_backup_path(service.backup_dir / entry.name)
    assert media_backup.is_file()
    assert entry.media_size_bytes == media_backup.stat().st_size
    assert service.list_backups()[0].media_size_bytes == entry.media_size_bytes
    connection = sqlite3.connect(media_backup)
    try:
        assert connection.execute(
            "SELECT value FROM media_probe"
        ).fetchone() == ("image",)
    finally:
        connection.close()


def test_missing_media_companion_is_tolerated(tmp_path: Path) -> None:
    library = _library(tmp_path)
    service = BackupService(library, MutableClock(START))

    entry = service.create("manual")

    assert entry.media_size_bytes is None
    assert not media_backup_path(service.backup_dir / entry.name).exists()


def test_failed_media_snapshot_leaves_no_half_pair(tmp_path: Path) -> None:
    library = _library(tmp_path)
    media = tmp_path / "library" / "library.media.sqlite"
    media.write_bytes(b"not a sqlite database")
    service = BackupService(
        library,
        MutableClock(START),
        media_library_path=media,
    )

    with pytest.raises(BackupError):
        service.create("manual")
    assert service.list_backups() == []


def test_daily_retention_removes_the_paired_media_snapshot(tmp_path: Path) -> None:
    library = _library(tmp_path)
    media = _media_library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(
        library,
        clock,
        media_library_path=media,
        daily_retention=2,
    )

    entries = []
    for _ in range(3):
        entries.append(service.create("daily"))
        clock.advance(timedelta(minutes=1))

    service.prune_daily()

    remaining = service.list_backups()
    assert len(remaining) == 2
    pruned = entries[0]
    assert not (service.backup_dir / pruned.name).exists()
    assert not media_backup_path(service.backup_dir / pruned.name).exists()
    assert media_backup_path(service.backup_dir / remaining[0].name).exists()
