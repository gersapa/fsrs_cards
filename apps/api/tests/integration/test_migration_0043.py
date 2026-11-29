"""Migration 0043: choice fields 1-12 and the six-field built-in."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from uuid import UUID, uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

MC_ID = UUID("00000000-0000-4000-8000-000000000004")
UPGRADE_TO = "0043_mc_twelve_choices"
DOWNGRADE_TO = "0042_external_backup_reminders"
NOW = "2026-11-12 00:00:00.000000"


def _render(choice_count: int) -> dict:
    return {
        "kind": "multiple_choice",
        "question": "{{front}}\n{{choices}}",
        "answer": "{{front}}\n{{choices}}\n{{correct_answers}}",
        "choice_fields": [f"choice_{index}" for index in range(1, choice_count + 1)],
        "correct_field": "correct",
    }


def _seed_old_library(path: Path) -> tuple[str, str]:
    """Downgrade-era data: an eight-choice built-in and a note using choice_7/8."""
    user_id = uuid4().hex
    deck_id = uuid4().hex
    preset_id = uuid4().hex
    note_id = uuid4().hex
    with sqlite3.connect(path) as connection:
        mc_id = MC_ID.hex
        # Revision 0042 predates the built-in source field; a fresh database
        # built by the current seed constants still carries it.
        connection.execute(
            "delete from note_type_fields "
            "where note_type_id = ? and name = 'source'",
            (mc_id,),
        )
        connection.execute(
            "update note_type_fields set ordinal = 9 "
            "where note_type_id = ? and name = 'correct'",
            (mc_id,),
        )
        connection.execute(
            "update note_type_fields set ordinal = 10 "
            "where note_type_id = ? and name = 'explanation'",
            (mc_id,),
        )
        for ordinal, name in ((7, "choice_7"), (8, "choice_8")):
            connection.execute(
                "insert into note_type_fields ("
                "note_type_id, ordinal, name, field_type, required, description, "
                "font_name, font_size, html_editor, rtl, collapsed, "
                "exclude_from_search) values (?, ?, ?, 'text', 0, null, null, "
                "null, 0, 0, 0, 0)",
                (mc_id, ordinal, name),
            )
        row = connection.execute(
            "select template_id, render from card_templates "
            "where note_type_id = ? and deleted_at is null",
            (mc_id,),
        ).fetchone()
        assert row is not None
        connection.execute(
            "update card_templates set render = ? where template_id = ?",
            (json.dumps(_render(8)), row[0]),
        )

        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, NOW, NOW),
        )
        connection.execute(
            "insert into presets (preset_id, user_id, name, parameters, "
            "desired_retention, learning_steps, relearning_steps, "
            "maximum_interval, enable_fuzzing, new_per_day, reviews_per_day, "
            "version, created_at, updated_at) values (?, ?, 'Default', '[]', "
            "0.9, '[]', '[]', 36500, 1, 20, 200, 0, ?, ?)",
            (preset_id, user_id, NOW, NOW),
        )
        connection.execute(
            "insert into decks (deck_id, user_id, name, preset_id, position, "
            "created_at, updated_at) values (?, ?, 'Default', ?, 0, ?, ?)",
            (deck_id, user_id, preset_id, NOW, NOW),
        )
        values = {
            "front": "Eight?",
            **{f"choice_{index}": f"Choice {index}" for index in range(1, 9)},
            "correct": "a,g",
            "explanation": "",
        }
        connection.execute(
            "insert into notes (note_id, user_id, note_type_id, deck_id, guid, "
            "content_hash, revision, fields, created_at, updated_at) values "
            "(?, ?, ?, ?, ?, ?, 1, ?, ?, ?)",
            (
                note_id,
                user_id,
                mc_id,
                deck_id,
                f"guid-{note_id}",
                "old-hash",
                json.dumps({"schema_version": 1, "values": values}),
                NOW,
                NOW,
            ),
        )
        for position in (0, 1, 6, 7):
            connection.execute(
                "insert into note_options (option_id, user_id, note_id, position, "
                "text, is_correct, created_at, updated_at) values (?, ?, ?, ?, "
                "?, ?, ?, ?)",
                (
                    uuid4().hex,
                    user_id,
                    note_id,
                    position,
                    "x",
                    1 if position in (0, 6) else 0,
                    NOW,
                    NOW,
                ),
            )
    return user_id, note_id


def _mc_fields(path: Path) -> dict[str, int]:
    with sqlite3.connect(path) as connection:
        return {
            row[0]: row[1]
            for row in connection.execute(
                "select name, ordinal from note_type_fields "
                "where note_type_id = ?",
                (MC_ID.hex,),
            )
        }


def test_migration_0043_trims_the_builtin_and_raises_the_checks(
    tmp_path: Path,
) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    config = alembic_config(url)
    command.upgrade(config, DOWNGRADE_TO)
    _user_id, _note_id = _seed_old_library(path)

    command.upgrade(config, UPGRADE_TO)

    fields = _mc_fields(path)
    assert set(fields) == {
        "front",
        "choice_1",
        "choice_2",
        "choice_3",
        "choice_4",
        "choice_5",
        "choice_6",
        "correct",
        "explanation",
    }
    assert fields["correct"] == 7
    assert fields["explanation"] == 8

    with sqlite3.connect(path) as connection:
        schema_version = connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0]
        render = json.loads(
            connection.execute(
                "select render from card_templates where note_type_id = ?",
                (MC_ID.hex,),
            ).fetchone()[0]
        )
        note_fields, revision, content_hash = connection.execute(
            "select fields, revision, content_hash from notes"
        ).fetchone()
        values = json.loads(note_fields)["values"]
        positions = [
            row[0]
            for row in connection.execute(
                "select position from note_options order by position"
            )
        ]
        note_options_sql = connection.execute(
            "select sql from sqlite_master where name = 'note_options'"
        ).fetchone()[0]
        presentation_options_sql = connection.execute(
            "select sql from sqlite_master "
            "where name = 'card_presentation_options'"
        ).fetchone()[0]

    assert schema_version == 41
    assert render["choice_fields"] == [f"choice_{index}" for index in range(1, 7)]
    assert values["correct"] == "a"
    assert "choice_7" not in values
    assert "choice_8" not in values
    assert revision == 2
    assert content_hash != "old-hash"
    assert positions == [0, 1]
    assert "position <= 11" in note_options_sql
    assert "display_position <= 11" in presentation_options_sql

    command.downgrade(config, DOWNGRADE_TO)

    fields = _mc_fields(path)
    assert "choice_7" in fields
    assert "choice_8" in fields
    with sqlite3.connect(path) as connection:
        schema_version = connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0]
        render = json.loads(
            connection.execute(
                "select render from card_templates where note_type_id = ?",
                (MC_ID.hex,),
            ).fetchone()[0]
        )
        note_options_sql = connection.execute(
            "select sql from sqlite_master where name = 'note_options'"
        ).fetchone()[0]
    assert schema_version == 40
    assert render["choice_fields"] == [f"choice_{index}" for index in range(1, 9)]
    assert "position <= 7" in note_options_sql
