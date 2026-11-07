"""Migration 0037 creates per-user Browser panel settings."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-01 00:00:00.000000"


def test_0037_creates_browser_settings_and_downgrades(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0036_card_schedule_changes")

    user_id = uuid4().hex
    with sqlite3.connect(path) as connection:
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, NOW, NOW),
        )

    command.upgrade(config, "0037_browser_settings")
    with sqlite3.connect(path) as connection:
        columns = {
            row[1]
            for row in connection.execute("pragma table_info(browser_settings)")
        }
        assert columns == {"user_id", "editor_open", "updated_at"}
        connection.execute(
            "insert into browser_settings (user_id, updated_at) values (?, ?)",
            (user_id, NOW),
        )
        row = connection.execute(
            "select editor_open from browser_settings where user_id = ?",
            (user_id,),
        ).fetchone()
        assert row == (0,)
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 35

    command.downgrade(config, "0036_card_schedule_changes")
    with sqlite3.connect(path) as connection:
        tables = {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "browser_settings" not in tables
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 34
