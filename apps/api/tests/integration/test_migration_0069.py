"""Migration 0069 adds the new-cards-ignore-review-limit switch."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, sqlite_url

PREVIOUS = "0068_burying_options_and_provenance"


def test_new_cards_ignore_review_limit_switch(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        names = {
            row[1]
            for row in connection.execute("pragma table_info(preset_options)")
        }
        assert "new_cards_ignore_review_limit" not in names
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 65

    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {
            row[1]: row
            for row in connection.execute("pragma table_info(preset_options)")
        }
        column = columns["new_cards_ignore_review_limit"]
        assert column[3] == 1  # NOT NULL
        assert column[4] == "1"  # server default true
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 68

    command.downgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        names = {
            row[1]
            for row in connection.execute("pragma table_info(preset_options)")
        }
        assert "new_cards_ignore_review_limit" not in names
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 65
