"""Migration 0045 compacts review-log values and merges the daily indexes."""

from __future__ import annotations

import json
import sqlite3
from datetime import UTC, date, datetime
from pathlib import Path
from uuid import UUID, uuid4

from alembic import command
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.browser_index import (
    SqlBrowserIndexRepository,
)
from tests.support import alembic_config, sqlite_url

BASE = "2026-11-01 00:00:00.000000"
EPOCH = datetime(1970, 1, 1)
EPOCH_DATE = date(1970, 1, 1)


def _micros(value: str) -> int:
    moment = datetime.fromisoformat(value)
    delta = moment - EPOCH
    return delta.days * 86_400_000_000 + delta.seconds * 1_000_000 + delta.microseconds


def _day(value: str) -> int:
    return (date.fromisoformat(value) - EPOCH_DATE).days


def _seed_parents(connection: sqlite3.Connection) -> tuple[str, str, str]:
    user_id = uuid4().hex
    preset_id = uuid4().hex
    card_id = uuid4().hex
    connection.execute(
        "insert into users (user_id, display_name, is_local, created_at, updated_at) "
        "values (?, 'Migration', 1, ?, ?)",
        (user_id, BASE, BASE),
    )
    connection.execute(
        "insert into presets (preset_id, user_id, name, parameters, desired_retention, "
        "learning_steps, relearning_steps, maximum_interval, enable_fuzzing, "
        "new_per_day, reviews_per_day, version, created_at, updated_at) "
        "values (?, ?, 'Preset', ?, 0.9, ?, ?, 36500, 1, 20, 200, 0, ?, ?)",
        (
            preset_id,
            user_id,
            json.dumps([0.4] * 21),
            json.dumps([60, 600]),
            json.dumps([600]),
            BASE,
            BASE,
        ),
    )
    connection.execute(
        "insert into cards (card_id, user_id, preset_id, state, due, created_at, "
        "updated_at, reps, lapses, version) values (?, ?, ?, 2, ?, ?, ?, 1, 0, 0)",
        (card_id, user_id, preset_id, BASE, BASE, BASE),
    )
    return user_id, preset_id, card_id


def _insert_logs(
    connection: sqlite3.Connection,
    user_id: str,
    preset_id: str,
    card_id: str,
) -> list[str]:
    rows = (
        (
            uuid4().hex,
            user_id,
            card_id,
            preset_id,
            0,
            0,
            "contract",
            3,
            "2026-11-01 11:12:49.040735",
            "2026-10-31",
            "Europe/Berlin",
            4,
            60,
            0,
            0,
            0.9,
            "card",
            0,
            0,
            None,
            None,
            1,
            0,
            0.5,
            5.0,
            0,
            600,
            None,
            "2026-11-01 11:12:49.040735",
        ),
        (
            uuid4().hex,
            user_id,
            card_id,
            preset_id,
            0,
            1,
            "parameters",
            4,
            "2026-11-02 09:00:00.999999",
            "2026-11-02",
            "UTC",
            4,
            0,
            1,
            1,
            0.85,
            "deck",
            1,
            0,
            0.5,
            5.0,
            2,
            None,
            10.123456789,
            5.987654321,
            10,
            864_000,
            1234,
            "2026-11-02 10:00:00.000000",
        ),
        (
            uuid4().hex,
            user_id,
            card_id,
            preset_id,
            0,
            2,
            "x",
            1,
            "2026-11-03 00:00:00.000001",
            "2026-11-03",
            "UTC",
            4,
            -300,
            2,
            2,
            0.8,
            "preset",
            2,
            None,
            10.123456789,
            5.987654321,
            3,
            0,
            0.25,
            8.75,
            0,
            60,
            0,
            "2026-11-03 00:00:00.000001",
        ),
    )
    connection.executemany(
        "insert into review_logs (log_id, user_id, card_id, preset_id, preset_version, "
        "sequence, parameters_hash, rating, review_time, study_day, timezone, "
        "day_start_hour, utc_offset_minutes, elapsed_study_days, elapsed_engine_days, "
        "effective_desired_retention, retention_source, state_before, step_before, "
        "stability_before, difficulty_before, state_after, step_after, stability_after, "
        "difficulty_after, scheduled_interval_days, scheduled_interval_seconds, "
        "duration_ms, created_at) values (" + ", ".join("?" for _ in range(29)) + ")",
        rows,
    )
    return [row[0] for row in rows]


def test_current_readers_tolerate_legacy_aggregate_storage(tmp_path: Path) -> None:
    """Historical browser rebuilds must read the schema-42 log shape."""
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0044_long_note_tags")
    with sqlite3.connect(path) as connection:
        connection.row_factory = sqlite3.Row
        user_id, preset_id, card_id = _seed_parents(connection)
        _insert_logs(connection, user_id, preset_id, card_id)

    engine = create_engine(sqlite_url(path))
    try:
        with Session(engine) as session:
            browser = SqlBrowserIndexRepository(session)
            stats = browser._review_stats(UUID(user_id), [UUID(card_id)])[
                UUID(card_id)
            ]
            assert stats.first_review == datetime(
                2026, 11, 1, 11, 12, 49, 40735, tzinfo=UTC
            )
            assert stats.first_review_day == date(2026, 10, 31)
            assert stats.last_review_day == date(2026, 11, 3)
            assert stats.review_count == 1
            assert stats.duration_total_ms == 1234
            assert stats.duration_count == 2
    finally:
        engine.dispose()


def test_0045_compacts_and_round_trips_review_logs(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0044_long_note_tags")
    with sqlite3.connect(path) as connection:
        connection.row_factory = sqlite3.Row
        user_id, preset_id, card_id = _seed_parents(connection)
        _insert_logs(connection, user_id, preset_id, card_id)

    command.upgrade(config, "0045_review_log_compact")
    with sqlite3.connect(path) as connection:
        connection.row_factory = sqlite3.Row
        types = {
            row["name"]: row["type"].upper()
            for row in connection.execute("pragma table_info(review_logs)")
        }
        assert "INT" in types["review_time"]
        assert "INT" in types["study_day"]
        assert "INT" in types["retention_source"]
        assert "INT" in types["created_at"]
        indexes = {
            row["name"]
            for row in connection.execute("pragma index_list(review_logs)")
        }
        assert "ix_review_logs_user_id_card_id_review_time" in indexes
        assert (
            "ix_review_logs_user_id_preset_id_study_day_state_before_rating"
            in indexes
        )
        assert "ix_review_logs_user_id_preset_id_study_day_state_before" not in indexes
        assert "ix_review_logs_user_id_preset_id_study_day_rating" not in indexes
        rows = connection.execute(
            "select * from review_logs order by sequence"
        ).fetchall()
        assert len(rows) == 3
        first, second, third = rows
        assert first["review_time"] == _micros("2026-11-01 11:12:49.040735")
        assert first["study_day"] == _day("2026-10-31")
        assert first["created_at"] == _micros("2026-11-01 11:12:49.040735")
        assert first["retention_source"] == 0
        assert first["parameters_hash"] == "contract"
        assert first["step_before"] == 0
        assert first["stability_before"] is None
        assert first["duration_ms"] is None

        assert second["review_time"] == _micros("2026-11-02 09:00:00.999999")
        assert second["created_at"] == _micros("2026-11-02 10:00:00.000000")
        assert second["retention_source"] == 1
        assert second["parameters_hash"] == "parameters"
        assert second["stability_after"] == 10.123456789

        assert third["review_time"] == _micros("2026-11-03 00:00:00.000001")
        assert third["retention_source"] == 2
        assert third["parameters_hash"] == "x"
        assert third["step_before"] is None
        assert third["stability_before"] == 10.123456789
        assert third["utc_offset_minutes"] == -300
        assert connection.execute("pragma foreign_key_check").fetchall() == []
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 43

    command.downgrade(config, "0044_long_note_tags")
    with sqlite3.connect(path) as connection:
        connection.row_factory = sqlite3.Row
        types = {
            row["name"]: row["type"].upper()
            for row in connection.execute("pragma table_info(review_logs)")
        }
        assert "TIME" in types["review_time"] or "DATE" in types["review_time"]
        assert "DATE" in types["study_day"]
        assert "CHAR" in types["retention_source"]
        indexes = {
            row["name"]
            for row in connection.execute("pragma index_list(review_logs)")
        }
        assert "ix_review_logs_user_id_preset_id_study_day_state_before" in indexes
        assert "ix_review_logs_user_id_preset_id_study_day_rating" in indexes
        assert (
            "ix_review_logs_user_id_preset_id_study_day_state_before_rating"
            not in indexes
        )
        rows = connection.execute(
            "select * from review_logs order by sequence"
        ).fetchall()
        assert len(rows) == 3
        first, second, third = rows
        assert _micros(first["review_time"]) == _micros(
            "2026-11-01 11:12:49.040735"
        )
        assert first["study_day"] == "2026-10-31"
        assert first["retention_source"] == "card"
        assert first["parameters_hash"] == "contract"
        assert _micros(second["created_at"]) == _micros(
            "2026-11-02 10:00:00.000000"
        )
        assert second["retention_source"] == "deck"
        assert third["retention_source"] == "preset"
        assert third["utc_offset_minutes"] == -300
        assert connection.execute("pragma foreign_key_check").fetchall() == []
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 42
