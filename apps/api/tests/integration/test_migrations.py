"""Migration round-trip against a real SQLite library file."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from tests.support import downgrade, sqlite_url, upgrade


def test_migrations_create_and_drop_schema(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)

    upgrade(url)
    with sqlite3.connect(path) as connection:
        tables = {row[0] for row in connection.execute("select name from sqlite_master where type='table'")}
        assert {
            "alembic_version",
            "library_meta",
            "users",
            "presets",
            "cards",
            "review_logs",
            "user_settings",
            "note_types",
            "note_type_fields",
            "card_templates",
            "decks",
            "notes",
            "note_options",
            "card_definitions",
            "tags",
            "note_tags",
            "card_priorities",
            "priority_labels",
            "groups",
            "group_members",
            "weight_profiles",
            "weight_profile_decks",
            "review_sessions",
            "review_session_items",
            "card_presentations",
            "card_presentation_options",
            "revision_plans",
            "revision_plan_versions",
            "revision_plan_days",
            "revision_planned_reviews",
            "revision_capacity_observations",
            "revision_plan_adjustments",
            "api_tokens",
            "preset_optimizations",
            "preset_options",
            "card_suspensions",
            "card_flags",
            "card_burials",
            "retention_options",
            "note_type_user_prefs",
        } <= tables
        row = connection.execute("select schema_version, app_version from library_meta").fetchone()
        assert row == (16, "0.1.0")
        user_columns = {
            row[1] for row in connection.execute("pragma table_info(users)")
        }
        assert {"email", "password_hash", "is_active"} <= user_columns
        token_columns = {
            row[1] for row in connection.execute("pragma table_info(api_tokens)")
        }
        assert "expires_at" in token_columns
        user_indexes = {
            row[1] for row in connection.execute("pragma index_list(users)")
        }
        assert "uq_users_email" in user_indexes
        journal_mode = connection.execute("pragma journal_mode").fetchone()[0]
        assert str(journal_mode).lower() == "wal"
        note_type_keys = {
            row[0]
            for row in connection.execute("select key from note_types order by key")
        }
        assert note_type_keys == {
            "basic",
            "basic_optional_reversed",
            "basic_reversed",
            "basic_type_in_answer",
            "cloze",
            "multiple_choice",
        }

    downgrade(url)
    with sqlite3.connect(path) as connection:
        tables = {row[0] for row in connection.execute("select name from sqlite_master where type='table'")}
        for table in (
            "users",
            "library_meta",
            "presets",
            "cards",
            "review_logs",
            "user_settings",
            "note_types",
            "notes",
            "decks",
            "weight_profiles",
            "review_sessions",
            "review_session_items",
            "card_presentations",
            "card_presentation_options",
            "revision_plans",
            "revision_plan_versions",
            "revision_planned_reviews",
        ):
            assert table not in tables
