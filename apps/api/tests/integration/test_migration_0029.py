"""Migration 0029 marks the default quick note types."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from alembic import command

from tests.support import alembic_config, sqlite_url


def _columns(path: Path, table: str) -> set[str]:
    with sqlite3.connect(path) as connection:
        return {row[1] for row in connection.execute(f"pragma table_info({table})")}


def test_0029_marks_basic_and_cloze_and_downgrades(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0028_browser_cards")

    assert "quick_add" not in _columns(path, "note_types")
    assert "quick_add" not in _columns(path, "note_type_user_prefs")

    command.upgrade(config, "0029_quick_add_note_types")
    with sqlite3.connect(path) as connection:
        values = dict(
            connection.execute(
                "select key, quick_add from note_types order by key"
            ).fetchall()
        )
        version = connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0]
    assert version == 29
    assert values["basic"] == 1
    assert values["cloze"] == 1
    assert values["basic_reversed"] == 0
    assert values["multiple_choice"] == 0

    command.downgrade(config, "0028_browser_cards")
    assert "quick_add" not in _columns(path, "note_types")
    assert "quick_add" not in _columns(path, "note_type_user_prefs")
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 28
