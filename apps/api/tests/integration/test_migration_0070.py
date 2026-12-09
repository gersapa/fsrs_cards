"""Migration 0070 adds the limits-start-from-top switch."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, sqlite_url

PREVIOUS = "0069_new_cards_ignore_review_limit"


def test_limits_start_from_top_switch(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        names = {
            row[1]
            for row in connection.execute("pragma table_info(preset_options)")
        }
        assert "limits_start_from_top" not in names
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 66

    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {
            row[1]: row
            for row in connection.execute("pragma table_info(preset_options)")
        }
        column = columns["limits_start_from_top"]
        assert column[3] == 1  # NOT NULL
        assert column[4] == "0"  # server default false
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 68

    command.downgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        names = {
            row[1]
            for row in connection.execute("pragma table_info(preset_options)")
        }
        assert "limits_start_from_top" not in names
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 66
