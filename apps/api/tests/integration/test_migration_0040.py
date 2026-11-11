"""Migration 0040 creates per-profile backup preferences."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-10 00:00:00.000000"


def test_0040_creates_backup_settings_and_downgrades(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0039_image_occlusion")

    user_id = uuid4().hex
    with sqlite3.connect(path) as connection:
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, NOW, NOW),
        )

    command.upgrade(config, "0040_backup_settings")
    with sqlite3.connect(path) as connection:
        columns = {
            row[1]
            for row in connection.execute("pragma table_info(backup_settings)")
        }
        assert columns == {"user_id", "directory", "daily_retention", "updated_at"}
        connection.execute(
            "insert into backup_settings (user_id, updated_at) values (?, ?)",
            (user_id, NOW),
        )
        row = connection.execute(
            "select directory, daily_retention from backup_settings "
            "where user_id = ?",
            (user_id,),
        ).fetchone()
        assert row == (None, 10)
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 38

    command.downgrade(config, "0039_image_occlusion")
    with sqlite3.connect(path) as connection:
        tables = {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "backup_settings" not in tables
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 37
