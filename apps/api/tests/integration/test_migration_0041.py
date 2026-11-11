"""Migration 0041 replaces daily retention with tiered backups."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-11 00:00:00.000000"


def test_0041_backfills_recent_count_and_downgrades(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0040_backup_settings")

    user_id = uuid4().hex
    with sqlite3.connect(path) as connection:
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, NOW, NOW),
        )
        connection.execute(
            "insert into backup_settings (user_id, daily_retention, updated_at) "
            "values (?, 25, ?)",
            (user_id, NOW),
        )

    command.upgrade(config, "0041_backup_retention_tiers")
    with sqlite3.connect(path) as connection:
        columns = {
            row[1]
            for row in connection.execute("pragma table_info(backup_settings)")
        }
        assert {
            "auto_interval_minutes",
            "recent_count",
            "daily_count",
            "weekly_count",
            "monthly_count",
        } <= columns
        assert "daily_retention" not in columns
        row = connection.execute(
            "select auto_interval_minutes, recent_count, daily_count, "
            "weekly_count, monthly_count from backup_settings "
            "where user_id = ?",
            (user_id,),
        ).fetchone()
        assert row == (30, 25, 7, 4, 6)
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 39

    command.downgrade(config, "0040_backup_settings")
    with sqlite3.connect(path) as connection:
        row = connection.execute(
            "select daily_retention from backup_settings where user_id = ?",
            (user_id,),
        ).fetchone()
        assert row == (25,)
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 38
