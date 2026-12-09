"""Migration 0071 adds the reschedule-on-change switch."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, sqlite_url

PREVIOUS = "0070_limits_start_from_top"


def test_reschedule_on_change_switch(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        names = {
            row[1]
            for row in connection.execute("pragma table_info(preset_options)")
        }
        assert "reschedule_on_change" not in names
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 67

    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {
            row[1]: row
            for row in connection.execute("pragma table_info(preset_options)")
        }
        column = columns["reschedule_on_change"]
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
        assert "reschedule_on_change" not in names
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 67
