"""Migration 0047 records recycle-bin metadata and restores schema 44."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, sqlite_url


def _columns(connection: sqlite3.Connection, table: str) -> set[str]:
    return {
        str(row[1])
        for row in connection.execute(f"pragma table_info({table})").fetchall()
    }


def _indexes(connection: sqlite3.Connection, table: str) -> set[str]:
    return {
        str(row[1])
        for row in connection.execute(f"pragma index_list({table})").fetchall()
    }


def _schema_version(connection: sqlite3.Connection) -> int:
    row = connection.execute(
        "select schema_version from library_meta"
    ).fetchone()
    return int(row[0])


def test_0047_adds_recycle_bin_metadata_and_round_trips(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0046_review_log_id_blob")

    with sqlite3.connect(path) as connection:
        assert "deleted_reason" not in _columns(connection, "notes")
        assert "deletion_batch_id" not in _columns(connection, "card_definitions")
        assert _schema_version(connection) == 44

    command.upgrade(config, "0047_content_recycle_bin")

    with sqlite3.connect(path) as connection:
        for table in ("notes", "card_definitions"):
            columns = _columns(connection, table)
            assert "deleted_reason" in columns
            assert "deletion_batch_id" in columns
            assert f"ix_{table}_user_id_deleted_at" in _indexes(connection, table)
        assert _schema_version(connection) == 45

    command.downgrade(config, "0046_review_log_id_blob")

    with sqlite3.connect(path) as connection:
        for table in ("notes", "card_definitions"):
            columns = _columns(connection, table)
            assert "deleted_reason" not in columns
            assert "deletion_batch_id" not in columns
            assert f"ix_{table}_user_id_deleted_at" not in _indexes(connection, table)
        assert _schema_version(connection) == 44
