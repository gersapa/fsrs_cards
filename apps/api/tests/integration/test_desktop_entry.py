"""Desktop sidecar migration, schema preflight, and socket helpers."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command

from fsrs_cards_api import desktop
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.modules.maintenance.errors import BackupError
from tests.support import alembic_config, sqlite_url

NOW = "2026-11-10 00:00:00.000000"


def test_migrations_dir_resolves_in_source_tree() -> None:
    assert (desktop.migrations_dir() / "env.py").is_file()


def test_migrate_creates_the_expected_schema_version(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    assert desktop.read_schema_version(url) is None

    desktop.migrate(url)

    assert desktop.read_schema_version(url) == desktop.EXPECTED_SCHEMA_VERSION
    assert desktop.EXPECTED_SCHEMA_VERSION == 50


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


def test_expected_alembic_revision_matches_the_migration_head(
    tmp_path: Path,
) -> None:
    from alembic.script import ScriptDirectory

    config = alembic_config(sqlite_url(tmp_path / "unused.sqlite"))
    assert (
        ScriptDirectory.from_config(config).get_current_head()
        == desktop.EXPECTED_ALEMBIC_REVISION
    )


def test_current_library_skips_migrate(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    desktop.migrate(url)
    state = desktop.read_library_state(url)
    assert state.schema_version == desktop.EXPECTED_SCHEMA_VERSION
    assert state.alembic_revision == desktop.EXPECTED_ALEMBIC_REVISION
    assert desktop.migration_is_current(state)

    calls: list[str] = []
    monkeypatch.setattr(desktop, "migrate", calls.append)
    assert desktop.prepare_library(url) is True
    assert calls == []


def test_stale_alembic_revision_uses_alembic(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    desktop.migrate(url)
    connection = sqlite3.connect(path)
    try:
        connection.execute(
            "UPDATE alembic_version "
            "SET version_num = '0041_backup_retention_tiers'"
        )
        connection.commit()
    finally:
        connection.close()

    calls: list[str] = []
    monkeypatch.setattr(desktop, "migrate", calls.append)
    assert desktop.prepare_library(url) is True
    assert calls == [url]


def test_fresh_library_migrates(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    url = sqlite_url(tmp_path / "fresh.sqlite")
    calls: list[str] = []
    monkeypatch.setattr(desktop, "migrate", calls.append)

    assert desktop.prepare_library(url) is False
    assert calls == [url]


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

    def fail(
        self: object,
        reason: str,
        *,
        backup_dir: Path | None = None,
    ) -> object:
        raise BackupError("disk full")

    monkeypatch.setattr(desktop.BackupService, "create", fail)
    with pytest.raises(RuntimeError, match="Refusing to migrate"):
        desktop.backup_before_migration(url)
    assert desktop.read_schema_version(url) == 7


def test_daily_backup_on_startup_is_limited(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    desktop.migrate(url)
    context = create_app_context(database_url=url, environment="test")
    try:
        first = desktop.create_startup_backup(context)
        assert first is not None
        assert first.reason == "auto"
        assert desktop.create_startup_backup(context) is None
    finally:
        context.dispose()


def test_post_ready_maintenance_waits_for_ready(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    desktop.migrate(url)
    context = create_app_context(database_url=url, environment="test")
    called = threading.Event()

    def record(_context: object) -> None:
        called.set()

    monkeypatch.setattr(desktop, "create_startup_backup", record)
    stop = threading.Event()
    ready = threading.Event()
    thread = threading.Thread(
        target=desktop._post_ready_maintenance,
        args=(context, stop, ready),
        kwargs={"create_startup": True},
        daemon=True,
    )
    try:
        thread.start()
        assert not called.wait(0.2)
        ready.set()
        assert called.wait(5)
    finally:
        stop.set()
        ready.set()
        thread.join(5)
        assert not thread.is_alive()
        context.dispose()


def test_missing_library_needs_no_backup(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "missing.sqlite")
    assert desktop.backup_before_migration(url) is None


def test_current_library_needs_no_pre_migration_backup(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    desktop.migrate(url)
    assert desktop.backup_before_migration(url) is None


def _set_backup_settings(
    path: Path,
    *,
    directory: str | None,
) -> None:
    connection = sqlite3.connect(path)
    try:
        user_id = uuid4().hex
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, NOW, NOW),
        )
        connection.execute(
            "insert into backup_settings (user_id, directory, "
            "auto_interval_minutes, recent_count, daily_count, weekly_count, "
            "monthly_count, updated_at) values (?, ?, 30, 10, 7, 4, 6, ?)",
            (user_id, directory, NOW),
        )
        connection.commit()
    finally:
        connection.close()


def test_backup_settings_defaults_on_an_older_schema(tmp_path: Path) -> None:
    url, _path = _older_library(tmp_path)
    assert desktop.read_backup_settings(url) is None


def test_backup_settings_tolerate_malformed_values(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    desktop.migrate(url)
    _set_backup_settings(path, directory="relative/backups")

    assert desktop.read_backup_settings(url) is None


def test_startup_daily_backup_uses_the_configured_folder(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    desktop.migrate(url)
    custom = tmp_path / "portable backups"
    custom.mkdir()
    _set_backup_settings(path, directory=str(custom))

    context = create_app_context(database_url=url, environment="test")
    try:
        entry = desktop.create_startup_backup(context)
    finally:
        context.dispose()

    assert entry is not None
    assert entry.path.parent == custom.resolve()
    assert (custom / entry.name).is_file()


def test_startup_daily_backup_falls_back_when_the_folder_is_unusable(
    tmp_path: Path,
) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    desktop.migrate(url)
    blocked = tmp_path / "blocked"
    blocked.write_text("not a folder", encoding="utf-8")
    _set_backup_settings(path, directory=str(blocked))

    context = create_app_context(database_url=url, environment="test")
    try:
        entry = desktop.create_startup_backup(context)
    finally:
        context.dispose()

    assert entry is not None
    assert entry.path.parent == (path.parent / "backups").resolve()


def test_pre_migration_backup_stays_local_and_copies_to_the_configured_folder(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    desktop.migrate(url)
    custom = tmp_path / "portable backups"
    custom.mkdir()
    _set_backup_settings(path, directory=str(custom))
    # Simulate a future schema bump so the current schema-38 library is
    # "older" without dropping the backup_settings table.
    monkeypatch.setattr(desktop, "EXPECTED_SCHEMA_VERSION", desktop.EXPECTED_SCHEMA_VERSION + 1)

    entry = desktop.backup_before_migration(url)

    assert entry is not None
    assert entry.path.parent == (path.parent / "backups").resolve()
    assert (path.parent / "backups" / entry.name).is_file()
    assert (custom / entry.name).is_file()


def test_pre_migration_backup_ignores_an_unusable_configured_folder(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    desktop.migrate(url)
    blocked = tmp_path / "blocked"
    blocked.write_text("not a folder", encoding="utf-8")
    _set_backup_settings(path, directory=str(blocked))
    monkeypatch.setattr(desktop, "EXPECTED_SCHEMA_VERSION", desktop.EXPECTED_SCHEMA_VERSION + 1)

    entry = desktop.backup_before_migration(url)

    assert entry is not None
    assert entry.path.parent == (path.parent / "backups").resolve()


def _profile_admin_payload(capsys: pytest.CaptureFixture[str]) -> dict[str, object]:
    lines = [line for line in capsys.readouterr().out.splitlines() if line.strip()]
    assert lines
    return json.loads(lines[-1])


def test_profile_admin_snapshot(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    path = tmp_path / "library.sqlite"
    desktop.migrate(sqlite_url(path))
    backup_dir = tmp_path / "backups"

    code = desktop.main(
        [
            "--profile-admin",
            "snapshot",
            "--library",
            str(path),
            "--backup-dir",
            str(backup_dir),
        ]
    )

    assert code == 0
    payload = _profile_admin_payload(capsys)
    assert payload["ok"] is True
    assert Path(str(payload["path"])).is_file()
    assert Path(str(payload["path"])).parent == backup_dir.resolve()


def test_profile_admin_lock_state_and_describe(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    path = tmp_path / "library.sqlite"
    desktop.migrate(sqlite_url(path))
    connection = sqlite3.connect(path)
    try:
        connection.execute(
            "insert into users (user_id, display_name, is_local, password_hash, "
            "created_at, updated_at) values (?, 'Default', 1, 'argon2-hash', ?, ?)",
            (uuid4().hex, NOW, NOW),
        )
        connection.commit()
    finally:
        connection.close()

    assert (
        desktop.main(
            ["--profile-admin", "lock-state", "--library", str(path)]
        )
        == 0
    )
    assert _profile_admin_payload(capsys) == {"locked": True}

    assert (
        desktop.main(
            ["--profile-admin", "describe", "--library", str(path)]
        )
        == 0
    )
    assert _profile_admin_payload(capsys) == {
        "displayName": "Default",
        "locked": True,
    }


def test_profile_admin_export(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    path = tmp_path / "library.sqlite"
    desktop.migrate(sqlite_url(path))
    destination = tmp_path / "portable"

    code = desktop.main(
        [
            "--profile-admin",
            "export",
            "--library",
            str(path),
            "--destination",
            str(destination),
        ]
    )

    assert code == 0
    payload = _profile_admin_payload(capsys)
    assert payload["ok"] is True
    assert (destination / "library.sqlite").is_file()


def test_profile_admin_reports_a_missing_library(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    code = desktop.main(
        [
            "--profile-admin",
            "lock-state",
            "--library",
            str(tmp_path / "missing.sqlite"),
        ]
    )

    assert code == 1
    payload = _profile_admin_payload(capsys)
    assert "not found" in str(payload["error"])


def _insert_local_user(path: Path, password_hash: str | None = None) -> None:
    connection = sqlite3.connect(path)
    try:
        connection.execute(
            "insert into users (user_id, display_name, is_local, password_hash, "
            "created_at, updated_at) values (?, 'Bob', 1, ?, ?, ?)",
            (uuid4().hex, password_hash, NOW, NOW),
        )
        connection.commit()
    finally:
        connection.close()


def test_profile_admin_renames_an_unprotected_profile(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    path = tmp_path / "library.sqlite"
    desktop.migrate(sqlite_url(path))
    _insert_local_user(path)

    code = desktop.main(
        [
            "--profile-admin",
            "rename",
            "--library",
            str(path),
            "--name",
            "Ana",
        ]
    )

    assert code == 0
    assert _profile_admin_payload(capsys)["displayName"] == "Ana"
    connection = sqlite3.connect(path)
    try:
        display_name = connection.execute(
            "select display_name from users where is_local = 1"
        ).fetchone()[0]
    finally:
        connection.close()
    assert display_name == "Ana"


def test_profile_admin_rename_refuses_a_protected_profile(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    path = tmp_path / "library.sqlite"
    desktop.migrate(sqlite_url(path))
    _insert_local_user(path, "argon2-hash")

    code = desktop.main(
        [
            "--profile-admin",
            "rename",
            "--library",
            str(path),
            "--name",
            "Ana",
        ]
    )

    assert code == 1
    assert "unlock" in str(_profile_admin_payload(capsys)["error"])
