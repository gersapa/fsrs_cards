"""Migration 0076 adds Markdown comments to documents."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, sqlite_url

PREVIOUS = "0075_card_skips"


def test_document_comments_migration(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        columns = {
            row[1]: row
            for row in connection.execute("pragma table_info(documents)")
        }
        assert "comments" not in columns
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 72

    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {
            row[1]: row
            for row in connection.execute("pragma table_info(documents)")
        }
        comments = columns["comments"]
        assert comments[3] == 1  # NOT NULL
        assert comments[4] == "''"  # server default empty string
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 73

    command.downgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        assert "comments" not in {
            row[1] for row in connection.execute("pragma table_info(documents)")
        }
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 72
