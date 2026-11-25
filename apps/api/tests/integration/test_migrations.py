"""Migration round-trip against a real SQLite library file."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, downgrade, sqlite_url, upgrade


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
            "exam_plans",
            "exam_grade_models",
            "api_tokens",
            "preset_optimizations",
            "preset_options",
            "card_suspensions",
            "card_flags",
            "card_burials",
            "note_search_fields",
            "browser_cards",
            "retention_options",
            "review_rating_keys",
            "note_type_user_prefs",
            "assistant_proposal_batches",
            "assistant_proposal_items",
            "assistant_proposal_events",
            "automation_tokens",
            "automation_token_events",
            "suggestion_settings",
            "browser_settings",
            "card_schedule_changes",
            "backup_settings",
            "deck_daily_limits_today",
        } <= tables
        row = connection.execute("select schema_version, app_version from library_meta").fetchone()
        assert row == (53, "0.1.0")
        deck_columns = {
            column[1]
            for column in connection.execute("pragma table_info(decks)")
        }
        assert {"new_per_day", "reviews_per_day"} <= deck_columns
        plan_columns = {
            column[1]
            for column in connection.execute("pragma table_info(exam_plans)")
        }
        assert {
            "grade_model_id",
            "grade_model_version",
            "grade_model_source",
            "grade_model_artifact_hash",
            "grade_model_label",
            "grade_model_personalized",
        } <= plan_columns
        tag_columns = {
            row[1]: row[2]
            for row in connection.execute("pragma table_info(tags)")
        }
        assert tag_columns["name"] == "VARCHAR(512)"
        assert tag_columns["name_fold"] == "TEXT"
        tags_sql = connection.execute(
            "select sql from sqlite_master where name = 'tags'"
        ).fetchone()[0]
        assert "uq_tags_user_id_name" in tags_sql
        backup_columns = {
            row[1] for row in connection.execute("pragma table_info(backup_settings)")
        }
        assert {
            "external_reminder_enabled",
            "external_reminder_amount",
            "external_reminder_unit",
            "external_default_directory",
            "external_reminder_started_at",
            "external_last_export_at",
            "external_snoozed_until",
        } <= backup_columns
        note_columns = {
            row[1] for row in connection.execute("pragma table_info(notes)")
        }
        assert {
            "search_text_raw",
            "search_text_fold",
            "has_searchable_fields",
            "sort_text",
            "answer_text",
            "tags_text",
        } <= note_columns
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
            "image_occlusion",
            "multiple_choice",
            "uworld_qbank",
        }
        uworld_fields = {
            row[0]: (row[1], row[2])
            for row in connection.execute(
                "select f.name, f.collapsed, f.exclude_from_search "
                "from note_type_fields f "
                "join note_types t on t.note_type_id = f.note_type_id "
                "where t.key = 'uworld_qbank'"
            )
        }
        assert len(uworld_fields) == 21
        assert uworld_fields["correct"] == (1, 1)
        uworld_render = connection.execute(
            "select c.render from card_templates c "
            "join note_types t on t.note_type_id = c.note_type_id "
            "where t.key = 'uworld_qbank'"
        ).fetchone()[0]
        assert "{{tag:uworld::subject}}" in uworld_render
        mc_fields = {
            row[0]
            for row in connection.execute(
                "select f.name from note_type_fields f "
                "join note_types t on t.note_type_id = f.note_type_id "
                "where t.key = 'multiple_choice'"
            )
        }
        assert {
            "front",
            "choice_1",
            "choice_2",
            "choice_6",
            "correct",
            "explanation",
        } <= mc_fields
        assert "choice_7" not in mc_fields
        assert "choice_8" not in mc_fields
        cloze_fields = {
            row[0]
            for row in connection.execute(
                "select f.name from note_type_fields f "
                "join note_types t on t.note_type_id = f.note_type_id "
                "where t.key = 'cloze'"
            )
        }
        assert cloze_fields == {"text", "back_extra"}
        note_type_columns = {
            row[1] for row in connection.execute("pragma table_info(note_types)")
        }
        assert "allows_multiple_correct" in note_type_columns
        pref_columns = {
            row[1]
            for row in connection.execute(
                "pragma table_info(note_type_user_prefs)"
            )
        }
        assert "allows_multiple_correct" in pref_columns
        presentation_option_columns = {
            row[1]
            for row in connection.execute(
                "pragma table_info(card_presentation_options)"
            )
        }
        assert "selected" in presentation_option_columns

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
        ):
            assert table not in tables


def test_downgrade_past_0014_removes_the_new_types_and_their_cards(
    tmp_path: Path,
) -> None:
    """A downgrade must not leave FSRS cards behind for deleted notes."""
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    upgrade(url)

    card_id = "a" * 32
    note_id = "b" * 32
    definition_id = "c" * 32
    user_id = "d" * 32
    preset_id = "e" * 32
    deck_id = "f" * 32
    now = "2026-11-01 00:00:00.000000"
    with sqlite3.connect(path) as connection:
        connection.execute(
            "insert into users (user_id, display_name, is_local, "
            "created_at, updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, now, now),
        )
        connection.execute(
            "insert into presets (preset_id, user_id, name, parameters, "
            "desired_retention, learning_steps, relearning_steps, "
            "maximum_interval, enable_fuzzing, new_per_day, reviews_per_day, "
            "version, created_at, updated_at) "
            "values (?, ?, 'Default', '[]', 0.9, '[]', '[]', 36500, 1, 20, 200, "
            "0, ?, ?)",
            (preset_id, user_id, now, now),
        )
        connection.execute(
            "insert into decks (deck_id, user_id, name, preset_id, position, "
            "created_at, updated_at) values (?, ?, 'Default', ?, 0, ?, ?)",
            (deck_id, user_id, preset_id, now, now),
        )
        note_type_id, template_id = connection.execute(
            "select nt.note_type_id, ct.template_id from note_types nt "
            "join card_templates ct on ct.note_type_id = nt.note_type_id "
            "where nt.key = 'basic_optional_reversed'"
        ).fetchone()
        connection.execute(
            "insert into cards (card_id, user_id, preset_id, state, due, "
            "created_at, updated_at, reps, lapses, version) "
            "values (?, ?, ?, 0, ?, ?, ?, 0, 0, 0)",
            (card_id, user_id, preset_id, now, now, now),
        )
        connection.execute(
            "insert into card_priorities (user_id, card_id, priority, "
            "created_at, updated_at) values (?, ?, 3, ?, ?)",
            (user_id, card_id, now, now),
        )
        connection.execute(
            "insert into notes (note_id, user_id, note_type_id, deck_id, guid, fields, "
            "created_at, updated_at) values (?, ?, ?, ?, ?, '{}', ?, ?)",
            (note_id, user_id, note_type_id, deck_id, f"guid-{note_id}", now, now),
        )
        connection.execute(
            "insert into card_definitions (card_definition_id, user_id, note_id, "
            "template_id, fsrs_card_id, ordinal, created_at, updated_at) "
            "values (?, ?, ?, ?, ?, 1, ?, ?)",
            (definition_id, user_id, note_id, template_id, card_id, now, now),
        )

    command.downgrade(alembic_config(url), "0013")
    with sqlite3.connect(path) as connection:
        for table in ("notes", "card_definitions", "card_priorities", "cards"):
            assert connection.execute(f"select count(*) from {table}").fetchone()[0] == 0

    # Re-upgrading seeds the defaults again and must not resurrect the old cards.
    command.upgrade(alembic_config(url), "head")
    with sqlite3.connect(path) as connection:
        assert connection.execute("select count(*) from cards").fetchone()[0] == 0
        keys = {
            row[0] for row in connection.execute("select key from note_types")
        }
        assert "basic_optional_reversed" in keys


def test_alembic_version_column_fits_the_longest_revision(tmp_path: Path) -> None:
    """PostgreSQL enforces the version table width; keep it above 32 chars."""
    path = tmp_path / "library.sqlite"
    upgrade(sqlite_url(path))
    with sqlite3.connect(path) as connection:
        columns = {
            row[1]: row[2]
            for row in connection.execute("pragma table_info(alembic_version)")
        }
    assert columns["version_num"].upper() == "VARCHAR(64)"
