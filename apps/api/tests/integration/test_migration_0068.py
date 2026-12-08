"""Migration 0068 adds burying switches and burial provenance."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, sqlite_url

PREVIOUS = "0067_note_field_headings"
SWITCHES = {
    "bury_new_siblings",
    "bury_review_siblings",
    "bury_interday_learning_siblings",
}


def test_burying_options_and_burial_provenance(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, PREVIOUS)
    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        preset_columns = {
            row[1]: row
            for row in connection.execute("pragma table_info(preset_options)")
        }
        for name in SWITCHES:
            column = preset_columns[name]
            assert column[3] == 1  # NOT NULL
            assert column[4] == "0"  # server default false

        burial_columns = {
            row[1]: row
            for row in connection.execute("pragma table_info(card_burials)")
        }
        assert burial_columns["reason"][3] == 1
        assert burial_columns["reason"][4] == "'manual'"
        assert burial_columns["source_log_id"][3] == 0

        burial_sql = connection.execute(
            "select sql from sqlite_master where name = 'card_burials'"
        ).fetchone()[0]
        assert "ck_card_burials_reason" in burial_sql
        assert "ck_card_burials_source_log" in burial_sql
        assert "fk_card_burials_user_id_source_log_id_review_logs" in burial_sql

        indexes = {
            row[1]
            for row in connection.execute("pragma index_list(card_burials)")
        }
        assert "ix_card_burials_user_id_source_log_id" in indexes

        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 65

    command.downgrade(config, PREVIOUS)

    with sqlite3.connect(path) as connection:
        preset_columns = {
            row[1]
            for row in connection.execute("pragma table_info(preset_options)")
        }
        assert SWITCHES.isdisjoint(preset_columns)
        burial_columns = {
            row[1]
            for row in connection.execute("pragma table_info(card_burials)")
        }
        assert {"reason", "source_log_id"}.isdisjoint(burial_columns)
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 64
