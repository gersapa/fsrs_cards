"""Migration 0046 converts review-log identifiers to 16-byte BLOBs."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import UUID, uuid4

from alembic import command

from tests.integration.test_migration_0045 import _insert_logs, _seed_parents
from tests.support import alembic_config, sqlite_url

BASE = "2026-11-01 00:00:00.000000"


def _insert_session_and_presentation(
    connection: sqlite3.Connection,
    *,
    user_id: str,
    card_id: str,
    log_ids: list[str],
) -> None:
    session_id = uuid4().hex
    connection.execute(
        "insert into review_sessions (session_id, user_id, mode, allow_ahead, "
        "scope_schema_version, scope_json, settings_schema_version, settings_json, "
        "seed, target_count, coverage_json, queue_as_of, status, created_at, "
        "updated_at) values (?, ?, 'normal', 1, 1, '{}', 1, '{}', 1, 1, '{}', "
        "?, 'ended', ?, ?)",
        (session_id, user_id, BASE, BASE, BASE),
    )
    connection.execute(
        "insert into review_session_items (item_id, user_id, session_id, card_id, "
        "source_kind, status, log_id, ordinal, original_due, study_day, created_at, "
        "updated_at, reviewed_at) values (?, ?, ?, ?, 'normal', 'reviewed', ?, 0, "
        "?, ?, ?, ?, ?)",
        (
            uuid4().hex,
            user_id,
            session_id,
            card_id,
            log_ids[0],
            BASE,
            "2026-11-01",
            BASE,
            BASE,
            BASE,
        ),
    )
    connection.execute(
        "insert into card_presentations (presentation_id, user_id, card_id, "
        "review_log_id, created_at, served_at, answered_at, selected_option_id, "
        "is_correct) values (?, ?, ?, ?, ?, ?, ?, null, 1)",
        (uuid4().hex, user_id, card_id, log_ids[1], BASE, BASE, BASE),
    )


def test_0046_converts_ids_and_round_trips(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0044_long_note_tags")
    with sqlite3.connect(path) as connection:
        connection.row_factory = sqlite3.Row
        user_id, preset_id, card_id = _seed_parents(connection)
        log_ids = _insert_logs(connection, user_id, preset_id, card_id)

    command.upgrade(config, "0045_review_log_compact")
    with sqlite3.connect(path) as connection:
        connection.row_factory = sqlite3.Row
        first_time = connection.execute(
            "select review_time from review_logs where sequence = 0"
        ).fetchone()[0]
        connection.execute(
            "update review_logs set review_time = ? where sequence = 1",
            (first_time,),
        )
        _insert_session_and_presentation(
            connection,
            user_id=user_id,
            card_id=card_id,
            log_ids=log_ids,
        )

    command.upgrade(config, "0046_review_log_id_blob")
    with sqlite3.connect(path) as connection:
        connection.row_factory = sqlite3.Row
        types = {
            row["name"]: row["type"].upper()
            for row in connection.execute("pragma table_info(review_logs)")
        }
        assert "BLOB" in types["log_id"]
        for table, column in (
            ("review_session_items", "log_id"),
            ("card_presentations", "review_log_id"),
        ):
            child_types = {
                row["name"]: row["type"].upper()
                for row in connection.execute(f"pragma table_info({table})")
            }
            assert "BLOB" in child_types[column]
            assert connection.execute(
                f"select length({column}) from {table} where {column} is not null"
            ).fetchone()[0] == 16

        expected_tie = sorted(
            (UUID(log_ids[0]).bytes, UUID(log_ids[1]).bytes)
        )
        expected_order = expected_tie + [UUID(log_ids[2]).bytes]
        rows = connection.execute(
            "select log_id from review_logs order by review_time, log_id"
        ).fetchall()
        assert [row[0] for row in rows] == expected_order
        assert connection.execute(
            "select log_id from review_session_items"
        ).fetchone()[0] == UUID(log_ids[0]).bytes
        assert connection.execute(
            "select review_log_id from card_presentations"
        ).fetchone()[0] == UUID(log_ids[1]).bytes
        assert connection.execute("pragma foreign_key_check").fetchall() == []
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 44

    command.downgrade(config, "0045_review_log_compact")
    with sqlite3.connect(path) as connection:
        connection.row_factory = sqlite3.Row
        types = {
            row["name"]: row["type"].upper()
            for row in connection.execute("pragma table_info(review_logs)")
        }
        assert "CHAR(32)" in types["log_id"]
        rows = connection.execute(
            "select log_id from review_logs order by review_time, log_id"
        ).fetchall()
        expected_text = [item.hex() for item in expected_tie]
        expected_text.append(UUID(log_ids[2]).hex)
        assert [row[0] for row in rows] == expected_text
        assert connection.execute(
            "select log_id from review_session_items"
        ).fetchone()[0] == UUID(log_ids[0]).hex
        assert connection.execute(
            "select review_log_id from card_presentations"
        ).fetchone()[0] == UUID(log_ids[1]).hex
        assert connection.execute("pragma foreign_key_check").fetchall() == []
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 43
