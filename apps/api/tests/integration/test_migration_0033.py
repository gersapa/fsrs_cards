"""Migration 0033 creates per-user Fast Add suggestion settings."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-01 00:00:00.000000"


def test_0033_creates_suggestion_settings_and_downgrades(
    tmp_path: Path,
) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0032_optional_basic_copy_back")

    user_id = uuid4().hex
    with sqlite3.connect(path) as connection:
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, NOW, NOW),
        )

    command.upgrade(config, "0033_suggestion_settings")
    with sqlite3.connect(path) as connection:
        columns = {
            row[1] for row in connection.execute(
                "pragma table_info(suggestion_settings)"
            )
        }
        assert columns == {
            "user_id",
            "max_tags",
            "tag_min_similarity",
            "max_decks",
            "deck_min_similarity",
            "updated_at",
        }
        connection.execute(
            "insert into suggestion_settings (user_id, updated_at) values (?, ?)",
            (user_id, NOW),
        )
        row = connection.execute(
            "select max_tags, tag_min_similarity, max_decks, "
            "deck_min_similarity from suggestion_settings where user_id = ?",
            (user_id,),
        ).fetchone()
        assert row == (7, 0.30, 4, 0.30)
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 31

    with sqlite3.connect(path) as connection:
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "insert into suggestion_settings (user_id, max_tags, "
                "tag_min_similarity, max_decks, deck_min_similarity, "
                "updated_at) values (?, 3, 0.30, 4, 0.30, ?)",
                (uuid4().hex, NOW),
            )

    command.downgrade(config, "0032_optional_basic_copy_back")
    with sqlite3.connect(path) as connection:
        tables = {
            row[0]
            for row in connection.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        assert "suggestion_settings" not in tables
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 30
