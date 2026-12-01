"""Online backup snapshots, naming, daily policy, and retention."""

from __future__ import annotations

import hashlib
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest

from fsrs_cards_api.infrastructure.backup.media import (
    media_manifest_path,
    read_manifest,
)
from fsrs_cards_api.infrastructure.backup.service import (
    BackupService,
    media_backup_path,
)
from fsrs_cards_api.infrastructure.media.blobs import (
    MediaBlobStore,
    base_storage_name,
)
from fsrs_cards_api.modules.maintenance.errors import (
    BackupConflict,
    BackupError,
    InvalidBackupRequest,
)
from fsrs_cards_api.modules.maintenance.settings import BackupSettings
from tests.support import PNG_1X1, sqlite_url, upgrade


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
    assert entry.schema_version == 64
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


def test_ensure_automatic_respects_the_interval(tmp_path: Path) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)
    settings = BackupSettings()

    created = service.ensure_automatic(settings)
    assert created is not None
    assert created.reason == "auto"

    clock.advance(timedelta(minutes=29))
    assert service.ensure_automatic(settings) is None

    clock.advance(timedelta(minutes=2))
    second = service.ensure_automatic(settings)
    assert second is not None
    assert second.name != created.name


def test_automatic_due_skips_snapshots_outside_the_interval(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)
    settings = BackupSettings()
    created = service.create("auto")

    opened: list[Path] = []
    original = BackupService._read_meta

    def record(path: Path) -> tuple[int, str | None] | None:
        opened.append(path)
        return original(path)

    monkeypatch.setattr(BackupService, "_read_meta", staticmethod(record))

    clock.advance(timedelta(minutes=25))
    # Warm the cached identity before counting opens.
    assert service.library_id is not None
    opened.clear()
    assert service.automatic_due(settings) is False
    assert opened == [created.path]

    clock.advance(timedelta(minutes=10))
    opened.clear()
    assert service.automatic_due(settings) is True
    assert opened == []


def test_automatic_due_ignores_another_library_in_a_shared_folder(
    tmp_path: Path,
) -> None:
    library_a = _library(tmp_path / "a")
    library_b = _library(tmp_path / "b")
    shared = tmp_path / "shared"
    shared.mkdir()
    clock = MutableClock(START)
    service_a = BackupService(library_a, clock)
    service_b = BackupService(library_b, clock)
    settings = BackupSettings()

    service_b.create("auto", backup_dir=shared)
    clock.advance(timedelta(minutes=5))

    # B's recent snapshot must not suppress A's backup in the shared folder.
    assert service_a.automatic_due(settings, backup_dir=shared) is True

    service_a.create("auto", backup_dir=shared)
    assert service_a.automatic_due(settings, backup_dir=shared) is False


def test_daily_retention_keeps_ten_and_other_reasons(tmp_path: Path) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)
    settings = BackupSettings(
        recent_count=3,
        daily_count=0,
        weekly_count=0,
        monthly_count=0,
    )

    for _ in range(4):
        service.create("daily")
        clock.advance(timedelta(minutes=1))
    manual = service.create("manual")
    pre_migration = service.create("pre-migration")
    pre_restore = service.create("pre-restore")

    service.prune_automatic(settings)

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
    )
    settings = BackupSettings(
        recent_count=2,
        daily_count=0,
        weekly_count=0,
        monthly_count=0,
    )

    entries = []
    for _ in range(3):
        entries.append(service.create("daily"))
        clock.advance(timedelta(minutes=1))

    service.prune_automatic(settings)

    remaining = service.list_backups()
    assert len(remaining) == 2
    pruned = entries[0]
    assert not (service.backup_dir / pruned.name).exists()
    assert not media_backup_path(service.backup_dir / pruned.name).exists()
    assert media_backup_path(service.backup_dir / remaining[0].name).exists()


def _library_id(library: Path) -> str:
    connection = sqlite3.connect(library)
    try:
        row = connection.execute("SELECT library_id FROM library_meta").fetchone()
    finally:
        connection.close()
    assert row is not None
    return str(row[0])


def _media_database(path: Path, library_id: str) -> Path:
    connection = sqlite3.connect(path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (schema_version INTEGER NOT NULL, "
            "library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, ?, '2026-11-10')",
            (library_id,),
        )
        connection.commit()
    finally:
        connection.close()
    return path


def test_custom_directory_is_used_for_create_and_list(tmp_path: Path) -> None:
    library = _library(tmp_path)
    custom = tmp_path / "portable backups"
    service = BackupService(library, MutableClock(START))

    entry = service.create("manual", backup_dir=custom)

    assert entry.path.parent == custom.resolve()
    assert (custom / entry.name).is_file()
    assert [item.name for item in service.list_backups(backup_dir=custom)] == [
        entry.name
    ]
    assert service.list_backups() == []


def test_foreign_library_snapshots_are_hidden_and_not_pruned(
    tmp_path: Path,
) -> None:
    library_a = _library(tmp_path)
    library_b = tmp_path / "other" / "library.sqlite"
    library_b.parent.mkdir()
    upgrade(sqlite_url(library_b))
    custom = tmp_path / "shared backups"
    custom.mkdir()
    clock_a = MutableClock(START)
    clock_b = MutableClock(START - timedelta(days=2))
    service_a = BackupService(library_a, clock_a)
    service_b = BackupService(library_b, clock_b)

    foreign = service_b.create("daily", backup_dir=custom)
    own = service_a.create("daily", backup_dir=custom)

    assert [entry.name for entry in service_a.list_backups(backup_dir=custom)] == [
        own.name
    ]
    service_a.prune_automatic(
        BackupSettings(
            recent_count=1,
            daily_count=0,
            weekly_count=0,
            monthly_count=0,
        ),
        backup_dir=custom,
    )
    assert (custom / foreign.name).is_file()
    assert (custom / own.name).is_file()


def test_export_writes_a_folder_and_refuses_a_silent_overwrite(
    tmp_path: Path,
) -> None:
    library = _library(tmp_path)
    service = BackupService(library, MutableClock(START))
    destination = tmp_path / "copy"

    entry = service.export(destination)

    assert entry.path == destination.resolve()
    assert (destination / "library.sqlite").is_file()
    assert (destination / ".fsrs-backup.json").is_file()
    assert service.inspect(destination).valid is True
    with pytest.raises(BackupConflict):
        service.export(destination)
    service.export(destination, overwrite=True)


def test_export_refuses_to_overwrite_a_folder_that_is_not_a_backup(
    tmp_path: Path,
) -> None:
    library = _library(tmp_path)
    service = BackupService(library, MutableClock(START))
    destination = tmp_path / "not-a-backup"
    destination.mkdir()
    keep = destination / "notes.txt"
    keep.write_text("keep", encoding="utf-8")

    with pytest.raises(BackupConflict):
        service.export(destination, overwrite=True)

    assert keep.read_text(encoding="utf-8") == "keep"


def test_export_pairs_legacy_media_and_removes_a_stale_companion(
    tmp_path: Path,
) -> None:
    library = _library(tmp_path)
    media = _media_database(_media_library(tmp_path), _library_id(library))
    destination = tmp_path / "copy"
    with_media = BackupService(
        library,
        MutableClock(START),
        media_library_path=media,
    )

    entry = with_media.export(destination)
    companion = destination / "library.media.sqlite"
    assert entry.media_size_bytes == companion.stat().st_size
    assert companion.is_file()
    assert entry.media_format == "legacy"

    without_media = BackupService(library, MutableClock(START))
    without_media.export(destination, overwrite=True)
    assert (destination / "library.sqlite").is_file()
    assert not companion.exists()


def test_export_rejects_the_live_library_set(tmp_path: Path) -> None:
    library = _library(tmp_path)
    media = _media_database(_media_library(tmp_path), _library_id(library))
    service = BackupService(
        library,
        MutableClock(START),
        media_library_path=media,
    )

    with pytest.raises(InvalidBackupRequest):
        service.export(tmp_path, overwrite=True)
    with pytest.raises(InvalidBackupRequest):
        service.export(library, overwrite=True)


def test_inspect_rejects_junk_newer_foreign_and_live_files(
    tmp_path: Path,
) -> None:
    library = _library(tmp_path)
    service = BackupService(library, MutableClock(START))

    junk = tmp_path / "junk.sqlite"
    junk.write_text("not a database", encoding="utf-8")
    assert service.inspect(junk).valid is False
    assert service.inspect(library).valid is False

    newer = tmp_path / "newer.sqlite"
    connection = sqlite3.connect(newer)
    try:
        connection.execute("CREATE TABLE library_meta (schema_version INTEGER)")
        connection.execute("INSERT INTO library_meta VALUES (99)")
        connection.commit()
    finally:
        connection.close()
    result = service.inspect(newer)
    assert result.valid is False
    assert "newer version" in (result.error or "")

    other = tmp_path / "other" / "library.sqlite"
    other.parent.mkdir()
    upgrade(sqlite_url(other))
    assert service.inspect(other).valid is False
    assert "different library" in (service.inspect(other).error or "")


def test_inspect_validates_the_legacy_media_companion(tmp_path: Path) -> None:
    library = _library(tmp_path)
    media = _media_database(_media_library(tmp_path), _library_id(library))
    service = BackupService(
        library,
        MutableClock(START),
        media_library_path=media,
    )
    destination = tmp_path / "copy"
    service.export(destination)

    valid = service.inspect(destination)
    assert valid.valid is True
    assert valid.is_folder is True
    assert valid.media_format == "legacy"
    assert valid.media_size_bytes is not None

    companion = destination / "library.media.sqlite"
    connection = sqlite3.connect(companion)
    try:
        connection.execute(
            "UPDATE media_meta SET library_id = ?",
            ("0" * 32,),
        )
        connection.commit()
    finally:
        connection.close()

    invalid = service.inspect(destination)
    assert invalid.valid is False
    assert "another library" in (invalid.error or "")


def _current_media(
    tmp_path: Path,
    library_id: str,
) -> tuple[Path, MediaBlobStore, str]:
    media_path = tmp_path / "library.media.sqlite"
    blob_store = MediaBlobStore(tmp_path / "library.media")
    storage_name = base_storage_name(START, "heart_chambers.png", "image/png")
    blob_store.write(storage_name, PNG_1X1)
    sha256 = hashlib.sha256(PNG_1X1).hexdigest()
    connection = sqlite3.connect(media_path)
    try:
        connection.execute(
            "CREATE TABLE media_meta (id INTEGER PRIMARY KEY, "
            "schema_version INTEGER NOT NULL, library_id TEXT, created_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_meta VALUES (1, 2, ?, ?)",
            (library_id, "2026-11-10 09:00:00.000000"),
        )
        connection.execute(
            "CREATE TABLE media_files (media_id TEXT PRIMARY KEY, user_id TEXT, "
            "sha256 TEXT, mime_type TEXT, original_name TEXT, byte_size INTEGER, "
            "width INTEGER, height INTEGER, content BLOB, storage_name TEXT, "
            "created_at TEXT, deleted_at TEXT)"
        )
        connection.execute(
            "INSERT INTO media_files VALUES (?, ?, ?, 'image/png', "
            "'heart_chambers.png', ?, 1, 1, NULL, ?, ?, NULL)",
            (
                uuid4().hex,
                uuid4().hex,
                sha256,
                len(PNG_1X1),
                storage_name,
                "2026-11-10 09:00:00.000000",
            ),
        )
        connection.commit()
    finally:
        connection.close()
    return media_path, blob_store, storage_name


def test_current_media_snapshot_uses_a_manifest_and_incremental_blobs(
    tmp_path: Path,
) -> None:
    library = _library(tmp_path)
    library_id = _library_id(library)
    media, blobs, storage_name = _current_media(tmp_path, library_id)
    service = BackupService(
        library,
        MutableClock(START),
        media_library_path=media,
        media_blob_root=blobs.root,
        media_blob_lock=blobs.lock,
    )

    entry = service.create("manual")

    assert entry.media_format == "current"
    assert entry.media_blob_count == 1
    assert entry.media_blob_bytes == len(PNG_1X1)
    manifest = read_manifest(media_manifest_path(entry.path))
    assert manifest is not None
    assert manifest.blobs[0].storage_name == storage_name
    backup_blob = (
        service.backup_dir
        / "media-blobs"
        / library_id
        / manifest.blobs[0].sha256[:2]
        / manifest.blobs[0].sha256
    )
    assert backup_blob.is_file()
    assert service.inspect(entry.path).valid is True

    second = service.create("manual")
    manifest_second = read_manifest(media_manifest_path(second.path))
    assert manifest_second is not None
    assert manifest_second.blobs[0].sha256 == manifest.blobs[0].sha256
    assert (service.backup_dir / "media-blobs").is_dir()


def test_current_media_export_is_a_browsable_folder(tmp_path: Path) -> None:
    library = _library(tmp_path)
    library_id = _library_id(library)
    media, blobs, storage_name = _current_media(tmp_path, library_id)
    service = BackupService(
        library,
        MutableClock(START),
        media_library_path=media,
        media_blob_root=blobs.root,
        media_blob_lock=blobs.lock,
    )
    destination = tmp_path / "portable"

    entry = service.export(destination)

    assert entry.media_format == "current"
    assert (destination / "library.sqlite").is_file()
    assert (destination / "library.media.sqlite").is_file()
    assert (destination / "media-manifest.json").is_file()
    assert (
        destination / "media" / storage_name
    ).read_bytes() == PNG_1X1
    assert (destination / "media" / "media-index.csv").is_file()
    valid = service.inspect(destination)
    assert valid.valid is True
    assert valid.is_folder is True
    assert valid.media_format == "current"
    assert valid.media_blob_count == 1


def _make_backup(service: BackupService, clock: MutableClock, moment: datetime, reason: str = "auto"):
    clock.instant = moment
    return service.create(reason)


def test_gfs_selection_keeps_a_union_of_tiers(tmp_path: Path) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)
    moments = [
        datetime(2026, 9, 1, 9, tzinfo=UTC),
        datetime(2026, 10, 1, 9, tzinfo=UTC),
        datetime(2026, 11, 1, 9, tzinfo=UTC),
        *[
            datetime(2026, 11, day, 9, tzinfo=UTC)
            for day in range(2, 11)
        ],
    ]
    for moment in moments:
        _make_backup(service, clock, moment)

    entries = service.list_backups()
    settings = BackupSettings(
        recent_count=2,
        daily_count=3,
        weekly_count=2,
        monthly_count=2,
    )
    kept = service.select_retained(entries, settings)

    # The two newest days, three daily representatives, two weekly and two
    # monthly representatives form a union; a file may carry several labels.
    names = {name for name, tiers in kept.items() if "recent" in tiers}
    assert len(names) == 2
    assert any("daily" in tiers for tiers in kept.values())
    assert any("weekly" in tiers for tiers in kept.values())
    assert any("monthly" in tiers for tiers in kept.values())
    assert len(kept) <= 2 + 3 + 2 + 2


def test_gfs_selection_handles_iso_year_boundary(tmp_path: Path) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)
    for moment in (
        datetime(2026, 12, 21, 9, tzinfo=UTC),
        datetime(2026, 12, 28, 9, tzinfo=UTC),  # ISO 2027-W01
        datetime(2027, 1, 4, 9, tzinfo=UTC),
    ):
        _make_backup(service, clock, moment)

    kept = service.select_retained(
        service.list_backups(),
        BackupSettings(
            recent_count=1,
            daily_count=0,
            weekly_count=2,
            monthly_count=0,
        ),
    )

    assert sum(1 for tiers in kept.values() if "weekly" in tiers) == 2


def test_future_dated_snapshot_is_treated_as_due(tmp_path: Path) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)
    settings = BackupSettings()
    first = service.ensure_automatic(settings)
    assert first is not None

    clock.instant = START - timedelta(hours=1)
    second = service.ensure_automatic(settings)
    assert second is not None
    assert second.name != first.name


def test_gfs_prune_removes_only_unselected_automatic_snapshots(
    tmp_path: Path,
) -> None:
    library = _library(tmp_path)
    clock = MutableClock(START)
    service = BackupService(library, clock)
    entries = []
    for index in range(5):
        entries.append(
            _make_backup(
                service,
                clock,
                START + timedelta(minutes=index),
            )
        )
    manual = service.create("manual")
    settings = BackupSettings(
        recent_count=2,
        daily_count=0,
        weekly_count=0,
        monthly_count=0,
    )

    service.prune_automatic(settings)

    names = {entry.name for entry in service.list_backups()}
    assert {entry.name for entry in entries[:3]}.isdisjoint(names)
    assert {entry.name for entry in entries[3:]}.issubset(names)
    assert manual.name in names


def test_media_snapshot_carries_tags(tmp_path: Path) -> None:
    library = _library(tmp_path)
    library_id = _library_id(library)
    media, blobs, _storage_name = _current_media(tmp_path, library_id)
    connection = sqlite3.connect(media)
    try:
        connection.execute("UPDATE media_meta SET schema_version=3")
        connection.execute(
            "CREATE TABLE media_tags (user_id TEXT, media_id TEXT, tag TEXT, "
            "created_at TEXT, PRIMARY KEY (user_id, media_id, tag))"
        )
        user_id, media_id = connection.execute(
            "SELECT user_id, media_id FROM media_files"
        ).fetchone()
        connection.execute(
            "INSERT INTO media_tags VALUES (?, ?, 'anatomy', "
            "'2026-11-10 09:00:00')",
            (user_id, media_id),
        )
        connection.commit()
    finally:
        connection.close()
    service = BackupService(
        library,
        MutableClock(START),
        media_library_path=media,
        media_blob_root=blobs.root,
        media_blob_lock=blobs.lock,
    )

    entry = service.create("manual")

    backup = sqlite3.connect(media_backup_path(entry.path))
    try:
        assert backup.execute("SELECT tag FROM media_tags").fetchall() == [
            ("anatomy",)
        ]
    finally:
        backup.close()
    assert service.inspect(entry.path).valid is True
