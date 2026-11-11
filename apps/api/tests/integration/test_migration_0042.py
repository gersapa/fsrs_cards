"""Migration 0042 adds external backup reminder preferences and state."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-11 00:00:00.000000"
REMINDER_COLUMNS = {
    "external_reminder_enabled",
    "external_reminder_amount",
    "external_reminder_unit",
    "external_default_directory",
    "external_reminder_started_at",
    "external_last_export_at",
    "external_snoozed_until",
}


def test_0042_adds_reminder_defaults_and_downgrades(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0041_backup_retention_tiers")

    existing_user = uuid4().hex
    new_user = uuid4().hex
    later_user = uuid4().hex
    with sqlite3.connect(path) as connection:
        for user_id in (existing_user, new_user):
            connection.execute(
                "insert into users (user_id, display_name, is_local, "
                "created_at, updated_at) values (?, 'Local', 1, ?, ?)",
                (user_id, NOW, NOW),
            )
        connection.execute(
            "insert into backup_settings (user_id, directory, updated_at) "
            "values (?, 'D:/Backups', ?)",
            (existing_user, NOW),
        )

    command.upgrade(config, "0042_external_backup_reminders")
    with sqlite3.connect(path) as connection:
        columns = {
            row[1]
            for row in connection.execute("pragma table_info(backup_settings)")
        }
        assert REMINDER_COLUMNS <= columns
        existing = connection.execute(
            "select external_reminder_enabled, external_reminder_amount, "
            "external_reminder_unit, external_default_directory, "
            "external_reminder_started_at, external_last_export_at, "
            "external_snoozed_until, directory "
            "from backup_settings where user_id = ?",
            (existing_user,),
        ).fetchone()
        assert existing is not None
        assert existing[0] == 1
        assert existing[1] == 1
        assert existing[2] == "weeks"
        assert existing[3] is None
        assert existing[4] is not None
        assert existing[5] is None
        assert existing[6] is None
        assert existing[7] == "D:/Backups"

        created = connection.execute(
            "select external_reminder_enabled, external_reminder_amount, "
            "external_reminder_unit, external_reminder_started_at "
            "from backup_settings where user_id = ?",
            (new_user,),
        ).fetchone()
        assert created is not None
        assert created[0] == 1
        assert created[1] == 1
        assert created[2] == "weeks"
        assert created[3] is not None

        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 40

        connection.execute(
            "insert into users (user_id, display_name, is_local, "
            "created_at, updated_at) values (?, 'Later', 1, ?, ?)",
            (later_user, NOW, NOW),
        )
        connection.execute(
            "insert into backup_settings (user_id, updated_at) values (?, ?)",
            (later_user, NOW),
        )
        after = connection.execute(
            "select external_reminder_enabled, external_reminder_amount, "
            "external_reminder_unit, external_reminder_started_at "
            "from backup_settings where user_id = ?",
            (later_user,),
        ).fetchone()
        assert after is not None
        assert after[0] == 1
        assert after[1] == 1
        assert after[2] == "weeks"
        assert after[3] is not None

    command.downgrade(config, "0041_backup_retention_tiers")
    with sqlite3.connect(path) as connection:
        columns = {
            row[1]
            for row in connection.execute("pragma table_info(backup_settings)")
        }
        assert not (REMINDER_COLUMNS & columns)
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 39
        assert connection.execute(
            "select count(*) from backup_settings"
        ).fetchone()[0] == 3
