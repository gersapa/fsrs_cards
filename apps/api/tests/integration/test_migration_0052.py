"""Migration 0052 widens the session mode and item-kind CHECKs."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command

from tests.support import alembic_config, sqlite_url, upgrade

NOW = "2026-11-23 12:00:00.000000"
DAY = "2026-11-23"


def _ddl(connection: sqlite3.Connection, table: str) -> str:
    row = connection.execute(
        "select sql from sqlite_master where type='table' and name=?",
        (table,),
    ).fetchone()
    assert row is not None and row[0] is not None
    return str(row[0])


def _indexes(connection: sqlite3.Connection, table: str) -> set[str]:
    return {
        str(row[0])
        for row in connection.execute(
            "select name from sqlite_master where type='index' and tbl_name=?",
            (table,),
        )
    }


def _seed_user_card(connection: sqlite3.Connection) -> tuple[str, str]:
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
    return user_id, card_id


def _insert_session(
    connection: sqlite3.Connection,
    *,
    mode: str,
    source_kind: str,
    user_id: str,
    card_id: str,
) -> tuple[str, str]:
    session_id = uuid4().hex
    connection.execute(
        "insert into review_sessions ("
        "session_id, user_id, mode, allow_ahead, scope_schema_version, scope_json, "
        "settings_schema_version, settings_json, seed, target_count, coverage_json, "
        "queue_as_of, status, ended_reason, created_at, updated_at, ended_at, deleted_at"
        ") values (?, ?, ?, 0, 1, '{}', 1, '{}', 1, null, '{}', ?, 'active', null, ?, ?, null, null)",
        (session_id, user_id, mode, NOW, NOW, NOW),
    )
    connection.execute(
        "insert into review_session_items ("
        "item_id, user_id, session_id, card_id, source_kind, status, log_id, ordinal, "
        "original_due, study_day, created_at, updated_at, reviewed_at"
        ") values (?, ?, ?, ?, ?, 'planned', null, 0, ?, ?, ?, ?, null)",
        (
            uuid4().hex,
            user_id,
            session_id,
            card_id,
            source_kind,
            NOW,
            DAY,
            NOW,
            NOW,
        ),
    )
    return user_id, session_id


def test_optimizer_mode_round_trip(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    upgrade(url)

    with sqlite3.connect(path) as connection:
        session_ddl = _ddl(connection, "review_sessions")
        item_ddl = _ddl(connection, "review_session_items")
        assert "'optimizer'" in session_ddl
        assert "'optimizer'" in item_ddl
        assert "uq_review_sessions_active_user" in _indexes(
            connection, "review_sessions"
        )
        assert "ix_review_session_items_session_id_status" in _indexes(
            connection, "review_session_items"
        )
        user_id, card_id = _seed_user_card(connection)
        user_id, session_id = _insert_session(
            connection,
            mode="optimizer",
            source_kind="optimizer",
            user_id=user_id,
            card_id=card_id,
        )
        assert connection.execute(
            "select mode from review_sessions where session_id=?",
            (session_id,),
        ).fetchone() == ("optimizer",)
        assert connection.execute(
            "select source_kind from review_session_items where session_id=?",
            (session_id,),
        ).fetchone() == ("optimizer",)

    config = alembic_config(url)
    command.downgrade(config, "0051_exam_plans")
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "select mode from review_sessions where session_id=?",
            (session_id,),
        ).fetchone() == ("normal",)
        assert connection.execute(
            "select source_kind from review_session_items where session_id=?",
            (session_id,),
        ).fetchone() == ("normal",)
        assert "'optimizer'" not in _ddl(connection, "review_sessions")
        assert "'optimizer'" not in _ddl(connection, "review_session_items")
        with pytest.raises(sqlite3.IntegrityError):
            blocked_user, blocked_card = _seed_user_card(connection)
            _insert_session(
                connection,
                mode="optimizer",
                source_kind="optimizer",
                user_id=blocked_user,
                card_id=blocked_card,
            )

    # The same library upgrades again; a previously mapped row can become an
    # optimizer session after the roll-forward.
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "update review_sessions set mode='optimizer' where session_id=?",
            (session_id,),
        )
        connection.execute(
            "update review_session_items set source_kind='optimizer' "
            "where session_id=?",
            (session_id,),
        )
        assert connection.execute(
            "select mode from review_sessions where session_id=?",
            (session_id,),
        ).fetchone() == ("optimizer",)
