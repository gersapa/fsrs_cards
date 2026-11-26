"""Migration round-trip against a real SQLite library file."""

from __future__ import annotations

import json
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
            "card_importance",
            "importance_labels",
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
            "statistics_review_buckets",
        } <= tables
        row = connection.execute("select schema_version, app_version from library_meta").fetchone()
        assert row == (59, "0.1.0")
        deck_columns = {
            column[1]
            for column in connection.execute("pragma table_info(decks)")
        }
        assert {
            "new_per_day",
            "reviews_per_day",
            "branch_importance_tenths",
        } <= deck_columns
        assert "default_importance_tier" not in deck_columns
        assert "priority_weight" not in deck_columns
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
            "importance",
        } <= note_columns
        browser_columns = {
            row[1]
            for row in connection.execute("pragma table_info(browser_cards)")
        }
        assert {
            "importance_tier",
            "importance_source",
            "importance_avg",
            "importance_breakdown",
        } <= browser_columns
        assert "priority" not in browser_columns
        assert "priority_avg" not in browser_columns
        assert "priority_breakdown" not in browser_columns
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
            "basic_user_ai_note",
            "cloze",
            "image_occlusion",
            "multiple_choice",
            "uworld_qbank",
            "uworld_tests",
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


def test_importance_migration_maps_legacy_values(tmp_path: Path) -> None:
    """0057 maps branch weights, seeds labels, and resets card priority to c."""
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    command.upgrade(alembic_config(url), "0056_basic_back_front_side")

    user_id = "a" * 32
    preset_id = "b" * 32
    deck_zero = "c" * 32
    deck_full = "d" * 32
    deck_neutral = "e" * 32
    card_id = "f" * 32
    definition_id = "2" * 32
    note_id = "1" * 32
    now = "2026-11-01 00:00:00.000000"

    with sqlite3.connect(path) as connection:
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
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
        for deck_id, weight in (
            (deck_zero, 0),
            (deck_full, 100),
            (deck_neutral, 50),
        ):
            connection.execute(
                "insert into decks (deck_id, user_id, name, preset_id, position, "
                "priority_weight, created_at, updated_at) "
                "values (?, ?, ?, ?, 0, ?, ?, ?)",
                (deck_id, user_id, f"Deck {weight}", preset_id, weight, now, now),
            )
        note_type_id = connection.execute(
            "select note_type_id from note_types where key = 'basic'"
        ).fetchone()[0]
        connection.execute(
            "insert into notes (note_id, user_id, note_type_id, deck_id, guid, "
            "content_hash, fields, created_at, updated_at) "
            "values (?, ?, ?, ?, ?, ?, '{}', ?, ?)",
            (note_id, user_id, note_type_id, deck_neutral, f"guid-{note_id}", "0" * 64, now, now),
        )
        connection.execute(
            "insert into cards (card_id, user_id, preset_id, state, due, "
            "created_at, updated_at, reps, lapses, version) "
            "values (?, ?, ?, 0, ?, ?, ?, 0, 0, 0)",
            (card_id, user_id, preset_id, now, now, now),
        )
        template_id = connection.execute(
            "select ct.template_id from note_types nt "
            "join card_templates ct on ct.note_type_id = nt.note_type_id "
            "where nt.key = 'basic'"
        ).fetchone()[0]
        connection.execute(
            "insert into card_definitions (card_definition_id, user_id, note_id, "
            "template_id, fsrs_card_id, ordinal, created_at, updated_at) "
            "values (?, ?, ?, ?, ?, 0, ?, ?)",
            (definition_id, user_id, note_id, template_id, card_id, now, now),
        )
        connection.execute(
            "insert into card_priorities (user_id, card_id, priority, "
            "created_at, updated_at) values (?, ?, 5, ?, ?)",
            (user_id, card_id, now, now),
        )
        connection.execute(
            "insert into browser_cards (user_id, card_id, card_definition_id, "
            "note_id, note_type_id, deck_id, template_key, template_name, "
            "template_name_fold, definition_ordinal, fields, tags, "
            "search_text_raw, search_text_fold, has_searchable_fields, "
            "sort_text, answer_text, tags_text, sort_prefix, answer_prefix, "
            "tags_prefix, state, due, reps, lapses, priority_avg, "
            "priority_breakdown, priority, flag, suspended, created_at, "
            "updated_at) values (?, ?, ?, ?, ?, ?, 'front', 'Front', 'front', "
            "0, '{}', '[]', '', '', 0, '', '', '', '', '', '', 0, ?, 0, 0, 4.5, "
            "?, 5, 0, 0, ?, ?)",
            (
                user_id,
                card_id,
                definition_id,
                note_id,
                note_type_id,
                deck_neutral,
                now,
                '[{"template_name": "Front", "ordinal": 0, "priority": 5}]',
                now,
                now,
            ),
        )

    command.upgrade(alembic_config(url), "head")

    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 59
        weights = dict(
            connection.execute(
                "select deck_id, branch_importance_tenths from decks"
            )
        )
        assert weights[deck_zero] == 10
        assert weights[deck_full] == 99
        assert weights[deck_neutral] == 50
        assert "default_importance_tier" not in {
            row[1] for row in connection.execute("pragma table_info(decks)")
        }

        labels = {
            tier: (label, value_tenths)
            for tier, label, value_tenths in connection.execute(
                "select tier, label, value_tenths from importance_labels "
                "where user_id = ?",
                (user_id,),
            )
        }
        assert labels == {
            1: ("Vital", 90),
            2: ("High-Yield", 50),
            3: ("Testable", 20),
        }

        assert connection.execute(
            "select importance from notes where note_id = ?", (note_id,)
        ).fetchone() == (None,)
        # The old explicit priority is discarded; no card override survives.
        assert connection.execute(
            "select count(*) from card_importance"
        ).fetchone()[0] == 0
        assert connection.execute(
            "select name from sqlite_master where name = 'card_priorities'"
        ).fetchone() is None
        tier, source, average, breakdown = connection.execute(
            "select importance_tier, importance_source, importance_avg, "
            "importance_breakdown from browser_cards where card_id = ?",
            (card_id,),
        ).fetchone()
        assert (tier, source, average) == (3, "default", 2.0)
        assert json.loads(breakdown) == [
            {"template_name": "Forward", "ordinal": 0, "tier": 3}
        ]

    command.downgrade(alembic_config(url), "0056_basic_back_front_side")
    with sqlite3.connect(path) as connection:
        weights = dict(
            connection.execute("select deck_id, priority_weight from decks")
        )
        assert weights[deck_zero] == 0
        assert weights[deck_full] == 100
        assert weights[deck_neutral] == 50
        assert connection.execute(
            "select priority from browser_cards where card_id = ?", (card_id,)
        ).fetchone() == (3,)
        tables = {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "card_importance" not in tables
        assert "importance_labels" not in tables
        assert "card_priorities" in tables
        assert "priority_labels" in tables
        note_columns = {
            row[1] for row in connection.execute("pragma table_info(notes)")
        }
        assert "importance" not in note_columns


def test_remove_deck_default_importance_repairs_browser_sources(
    tmp_path: Path,
) -> None:
    """0059 drops deck defaults, repairs ``deck`` rows, and narrows the check."""
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    command.upgrade(alembic_config(url), "0058_promote_builtin_note_types")

    user_id = "a" * 32
    preset_id = "b" * 32
    deck_id = "c" * 32
    card_id = "f" * 32
    definition_id = "2" * 32
    note_id = "1" * 32
    now = "2026-11-01 00:00:00.000000"

    with sqlite3.connect(path) as connection:
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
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
            "default_importance_tier, created_at, updated_at) "
            "values (?, ?, 'Deck', ?, 0, 1, ?, ?)",
            (deck_id, user_id, preset_id, now, now),
        )
        note_type_id = connection.execute(
            "select note_type_id from note_types where key = 'basic'"
        ).fetchone()[0]
        connection.execute(
            "insert into notes (note_id, user_id, note_type_id, deck_id, guid, "
            "content_hash, fields, importance, created_at, updated_at) "
            "values (?, ?, ?, ?, ?, ?, '{}', 2, ?, ?)",
            (
                note_id,
                user_id,
                note_type_id,
                deck_id,
                f"guid-{note_id}",
                "0" * 64,
                now,
                now,
            ),
        )
        connection.execute(
            "insert into cards (card_id, user_id, preset_id, state, due, "
            "created_at, updated_at, reps, lapses, version) "
            "values (?, ?, ?, 0, ?, ?, ?, 0, 0, 0)",
            (card_id, user_id, preset_id, now, now, now),
        )
        template_id = connection.execute(
            "select ct.template_id from note_types nt "
            "join card_templates ct on ct.note_type_id = nt.note_type_id "
            "where nt.key = 'basic'"
        ).fetchone()[0]
        connection.execute(
            "insert into card_definitions (card_definition_id, user_id, note_id, "
            "template_id, fsrs_card_id, ordinal, created_at, updated_at) "
            "values (?, ?, ?, ?, ?, 0, ?, ?)",
            (definition_id, user_id, note_id, template_id, card_id, now, now),
        )
        connection.execute(
            "insert into browser_cards (user_id, card_id, card_definition_id, "
            "note_id, note_type_id, deck_id, template_key, template_name, "
            "template_name_fold, definition_ordinal, fields, tags, "
            "search_text_raw, search_text_fold, has_searchable_fields, "
            "sort_text, answer_text, tags_text, sort_prefix, answer_prefix, "
            "tags_prefix, state, due, reps, lapses, importance_avg, "
            "importance_breakdown, importance_tier, importance_source, flag, "
            "suspended, created_at, updated_at) values (?, ?, ?, ?, ?, ?, "
            "'front', 'Front', 'front', 0, '{}', '[]', '', '', 0, '', '', '', "
            "'', '', '', 0, ?, 0, 0, 9.0, ?, 1, 'deck', 0, 0, ?, ?)",
            (
                user_id,
                card_id,
                definition_id,
                note_id,
                note_type_id,
                deck_id,
                now,
                '[{"template_name": "Front", "ordinal": 0, "tier": 1}]',
                now,
                now,
            ),
        )

    command.upgrade(alembic_config(url), "head")

    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 59
        assert "default_importance_tier" not in {
            row[1] for row in connection.execute("pragma table_info(decks)")
        }
        tier, source = connection.execute(
            "select importance_tier, importance_source from browser_cards "
            "where card_id = ?",
            (card_id,),
        ).fetchone()
        assert (tier, source) == (2, "note")
        assert connection.execute(
            "select importance_avg from browser_cards where card_id = ?",
            (card_id,),
        ).fetchone() == (5.0,)

    with sqlite3.connect(path) as connection:
        try:
            connection.execute(
                "update browser_cards set importance_source = 'deck' "
                "where card_id = ?",
                (card_id,),
            )
        except sqlite3.IntegrityError:
            pass
        else:
            raise AssertionError("the narrowed source check accepted 'deck'")

    command.downgrade(
        alembic_config(url),
        "0058_promote_builtin_note_types",
    )
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 56
        assert "default_importance_tier" in {
            row[1] for row in connection.execute("pragma table_info(decks)")
        }
        # The old deck default is not recoverable on downgrade.
        assert connection.execute(
            "select default_importance_tier from decks where deck_id = ?",
            (deck_id,),
        ).fetchone() == (None,)
        # The widened check accepts the legacy source again.
        connection.execute(
            "update browser_cards set importance_source = 'deck' "
            "where card_id = ?",
            (card_id,),
        )
        assert connection.execute(
            "select importance_source from browser_cards where card_id = ?",
            (card_id,),
        ).fetchone() == ("deck",)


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
            "insert into card_importance (user_id, card_id, tier, updated_at) "
            "values (?, ?, 3, ?)",
            (user_id, card_id, now),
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
