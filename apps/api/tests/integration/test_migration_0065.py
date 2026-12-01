"""Migration 0065 retires planner tables and optimizer session rows."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-23 12:00:00.000000"
DAY = "2026-11-23"


def _seed_user_preset_card(connection: sqlite3.Connection) -> tuple[str, str, str]:
    user_id = uuid4().hex
    preset_id = uuid4().hex
    card_id = uuid4().hex
    connection.execute(
        "insert into users (user_id, display_name, is_local, created_at, updated_at) "
        "values (?, 'Migration', 1, ?, ?)",
        (user_id, NOW, NOW),
    )
    connection.execute(
        "insert into presets (preset_id, user_id, name, parameters, desired_retention, "
        "learning_steps, relearning_steps, maximum_interval, enable_fuzzing, "
        "new_per_day, reviews_per_day, version, created_at, updated_at) "
        "values (?, ?, 'Preset', ?, 0.9, ?, ?, 36500, 1, 20, 200, 0, ?, ?)",
        (
            preset_id,
            user_id,
            "[" + ",".join(["0.4"] * 21) + "]",
            "[60, 600]",
            "[600]",
            NOW,
            NOW,
        ),
    )
    connection.execute(
        "insert into cards (card_id, user_id, preset_id, state, due, created_at, "
        "updated_at, reps, lapses, version) values (?, ?, ?, 2, ?, ?, ?, 1, 0, 0)",
        (card_id, user_id, preset_id, NOW, NOW, NOW),
    )
    return user_id, preset_id, card_id


def _insert_session(
    connection: sqlite3.Connection,
    *,
    mode: str,
    source_kind: str,
    user_id: str,
    card_id: str,
) -> tuple[str, str]:
    session_id = uuid4().hex
    item_id = uuid4().hex
    connection.execute(
        "insert into review_sessions ("
        "session_id, user_id, mode, allow_ahead, scope_schema_version, scope_json, "
        "settings_schema_version, settings_json, seed, target_count, coverage_json, "
        "queue_as_of, status, ended_reason, created_at, updated_at, ended_at, deleted_at"
        ") values (?, ?, ?, 0, 1, '{}', 1, '{}', 1, null, '{}', ?, 'ended', 'test', ?, ?, ?, null)",
        (session_id, user_id, mode, NOW, NOW, NOW, NOW),
    )
    connection.execute(
        "insert into review_session_items ("
        "item_id, user_id, session_id, card_id, source_kind, status, log_id, ordinal, "
        "original_due, study_day, created_at, updated_at, reviewed_at"
        ") values (?, ?, ?, ?, ?, 'planned', null, 0, ?, ?, ?, ?, null)",
        (item_id, user_id, session_id, card_id, source_kind, NOW, DAY, NOW, NOW),
    )
    return session_id, item_id


def _insert_log(
    connection: sqlite3.Connection,
    *,
    user_id: str,
    preset_id: str,
    card_id: str,
) -> str:
    log_id = uuid4().hex
    connection.execute(
        "insert into review_logs ("
        "log_id, user_id, card_id, preset_id, preset_version, sequence, "
        "parameters_hash, rating, review_time, study_day, timezone, day_start_hour, "
        "utc_offset_minutes, elapsed_study_days, elapsed_engine_days, "
        "effective_desired_retention, retention_source, state_before, step_before, "
        "stability_before, difficulty_before, state_after, step_after, "
        "stability_after, difficulty_after, scheduled_interval_days, "
        "scheduled_interval_seconds, duration_ms, created_at"
        ") values (?, ?, ?, ?, 0, 1, '', 3, ?, 0, 'UTC', 4, 0, 1, 1, 0.9, 0, "
        "2, null, 1.0, 5.0, 2, null, 2.0, 5.0, 1, 86400, null, ?)",
        (log_id, user_id, card_id, preset_id, NOW, NOW),
    )
    return log_id


def _insert_plan(connection: sqlite3.Connection, user_id: str) -> str:
    plan_id = uuid4().hex
    connection.execute(
        "insert into exam_plans ("
        "plan_id, user_id, status, exam_at, plan_start_at, time_zone, optimizer, "
        "daily_attempt_cap, request_json, result_json, snapshot_fingerprint, "
        "engine_id, engine_version, memory_model_id, memory_model_version, "
        "grade_model_id, grade_model_version, grade_model_source, "
        "grade_model_artifact_hash, grade_model_label, grade_model_personalized, "
        "created_at, superseded_at, supersedes_plan_id"
        ") values (?, ?, 'feasible', ?, ?, 'UTC', 'greedy', 100, '{}', '{}', "
        "'fingerprint', 'engine', '1', 'memory', '1', null, null, null, null, "
        "null, 0, ?, null, null)",
        (plan_id, user_id, NOW, NOW, NOW),
    )
    return plan_id


def _insert_grade_model(connection: sqlite3.Connection, user_id: str) -> str:
    artifact_id = uuid4().hex
    connection.execute(
        "insert into exam_grade_models ("
        "artifact_id, user_id, model_id, model_version, source, label, "
        "artifact_hash, personalized, sufficient, total_observations, "
        "test_observations, model_json, disclosure_json, export_json, created_at"
        ") values (?, ?, 'model', '1', 'calibration', 'label', 'hash', 0, 0, 0, 0, "
        "'{}', '{}', '{}', ?)",
        (artifact_id, user_id, NOW),
    )
    return artifact_id


def test_retire_exam_planner(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    config = alembic_config(url)
    command.upgrade(config, "0064_source_field_after_back")
    with sqlite3.connect(path) as connection:
        user_id, preset_id, card_id = _seed_user_preset_card(connection)
        _, optimizer_item = _insert_session(
            connection,
            mode="optimizer",
            source_kind="optimizer",
            user_id=user_id,
            card_id=card_id,
        )
        normal_session, normal_item = _insert_session(
            connection,
            mode="normal",
            source_kind="normal",
            user_id=user_id,
            card_id=card_id,
        )
        log_id = _insert_log(
            connection,
            user_id=user_id,
            preset_id=preset_id,
            card_id=card_id,
        )
        _insert_plan(connection, user_id)
        _insert_grade_model(connection, user_id)

    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        tables = {
            str(row[0])
            for row in connection.execute(
                "select name from sqlite_master where type='table'"
            )
        }
        assert "exam_plans" not in tables
        assert "exam_grade_models" not in tables
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 64
        assert connection.execute(
            "select count(*) from review_sessions where mode = 'optimizer'"
        ).fetchone()[0] == 0
        assert connection.execute(
            "select count(*) from review_session_items where source_kind = 'optimizer'"
        ).fetchone()[0] == 0
        assert connection.execute(
            "select session_id from review_sessions"
        ).fetchall() == [(normal_session,)]
        assert connection.execute(
            "select item_id from review_session_items"
        ).fetchall() == [(normal_item,)]
        assert connection.execute(
            "select log_id from review_logs"
        ).fetchall() == [(log_id,)]
        assert connection.execute(
            "select item_id from review_session_items where item_id = ?",
            (optimizer_item,),
        ).fetchone() is None

    command.downgrade(config, "0064_source_field_after_back")
    with sqlite3.connect(path) as connection:
        tables = {
            str(row[0])
            for row in connection.execute(
                "select name from sqlite_master where type='table'"
            )
        }
        assert "exam_plans" in tables
        assert "exam_grade_models" in tables
        assert connection.execute(
            "select count(*) from exam_plans"
        ).fetchone()[0] == 0
        assert connection.execute(
            "select count(*) from exam_grade_models"
        ).fetchone()[0] == 0
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 62
