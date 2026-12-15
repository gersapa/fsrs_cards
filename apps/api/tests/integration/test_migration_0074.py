"""Migration 0074 adds the independent document folder tree."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, sqlite_url

PREVIOUS = "0073_document_details"


def test_document_folders_migration(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        tables = {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "document_folders" not in tables
        assert "folder_id" not in {
            row[1] for row in connection.execute("pragma table_info(documents)")
        }
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 70

    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        tables = {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "document_folders" in tables
        columns = {
            row[1]: row
            for row in connection.execute("pragma table_info(documents)")
        }
        assert columns["folder_id"][3] == 0  # nullable
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 71

    command.downgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        tables = {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "document_folders" not in tables
        assert "folder_id" not in {
            row[1] for row in connection.execute("pragma table_info(documents)")
        }
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 70
