"""Migration 0027 backfills the browser-search read model."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-01 00:00:00.000000"


def test_0027_backfills_and_downgrades(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    url = sqlite_url(path)
    config = alembic_config(url)
    command.upgrade(config, "0026_optional_basic_back")

    user_id = uuid4().hex
    preset_id = uuid4().hex
    root_id = uuid4().hex
    child_id = uuid4().hex
    note_id = uuid4().hex
    tag_id = uuid4().hex
    with sqlite3.connect(path) as connection:
        note_type_id = connection.execute(
            "select note_type_id from note_types where key = 'basic'"
        ).fetchone()[0]
        template_id = connection.execute(
            "select template_id from card_templates where key = 'basic_forward'"
        ).fetchone()[0]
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
            "0.9, '[]', '[]', 36500, 1, 20, 200, 1, ?, ?)",
            (preset_id, user_id, NOW, NOW),
        )
        connection.execute(
            "insert into decks (deck_id, user_id, name, preset_id, position, "
            "created_at, updated_at) values (?, ?, 'Root', ?, 0, ?, ?)",
            (root_id, user_id, preset_id, NOW, NOW),
        )
        connection.execute(
            "insert into decks (deck_id, user_id, parent_deck_id, name, "
            "preset_id, position, created_at, updated_at) values (?, ?, ?, "
            "'Child', ?, 0, ?, ?)",
            (child_id, user_id, root_id, preset_id, NOW, NOW),
        )
        connection.execute(
            "insert into tags (tag_id, user_id, name, created_at) "
            "values (?, ?, 'geo', ?)",
            (tag_id, user_id, NOW),
        )
        connection.execute(
            "insert into notes (note_id, user_id, note_type_id, deck_id, guid, "
            "content_hash, revision, fields, created_at, updated_at) values "
            "(?, ?, ?, ?, 'guid', 'hash', 1, ?, ?, ?)",
            (
                note_id,
                user_id,
                note_type_id,
                child_id,
                '{"schema_version": 1, "values": {"front": "Straße test", '
                '"back": "Back test"}}',
                NOW,
                NOW,
            ),
        )
        connection.execute(
            "insert into note_tags (user_id, note_id, tag_id) values (?, ?, ?)",
            (user_id, note_id, tag_id),
        )
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        row = connection.execute(
            "select search_text_raw, search_text_fold, has_searchable_fields, "
            "sort_text, answer_text, tags_text from notes where note_id = ?",
            (note_id,),
        ).fetchone()
        assert row == (
            "\x1fStraße test\x1fBack test\x1f",
            "\x1fstrasse test\x1fback test\x1f",
            1,
            "strasse test",
            "back test",
            "geo",
        )
        fields = connection.execute(
            "select ordinal, field_name, field_name_fold, field_text, "
            "field_fold, searchable from note_search_fields "
            "where note_id = ? order by ordinal",
            (note_id,),
        ).fetchall()
        assert fields == [
            (0, "front", "front", "Straße test", "strasse test", 1),
            (1, "back", "back", "Back test", "back test", 1),
        ]
        paths = dict(
            connection.execute(
                "select deck_id, path_text from decks order by path_text"
            ).fetchall()
        )
        assert paths[root_id] == "Root"
        assert paths[child_id] == "Root::Child"
        folds = dict(
            connection.execute(
                "select path_text, path_fold from decks where deck_id = ?",
                (child_id,),
            ).fetchall()
        )
        assert folds["Root::Child"] == "root::child"
        assert connection.execute(
            "select name_fold from tags where tag_id = ?", (tag_id,)
        ).fetchone()[0] == "geo"
        assert connection.execute(
            "select name_fold from card_templates where template_id = ?",
            (template_id,),
        ).fetchone()[0] == "forward"

    command.downgrade(config, "0026_optional_basic_back")
    with sqlite3.connect(path) as connection:
        columns = {
            row[1] for row in connection.execute("pragma table_info(notes)")
        }
        assert "search_text_raw" not in columns
        tables = {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "note_search_fields" not in tables
        assert connection.execute(
            "select count(*) from notes where note_id = ?", (note_id,)
        ).fetchone()[0] == 1
