"""Migration 0031 marks materialized Basic copies for Fast Add."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-01 00:00:00.000000"


def test_0031_marks_materialized_basic_copy(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0030_session_soft_delete")

    user_id = uuid4().hex
    copy_id = uuid4().hex
    template_id = uuid4().hex
    with sqlite3.connect(path) as connection:
        basic_id = connection.execute(
            "select note_type_id from note_types where key = 'basic'"
        ).fetchone()[0]
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Local', 1, ?, ?)",
            (user_id, NOW, NOW),
        )
        connection.execute(
            "insert into note_types (note_type_id, user_id, key, name, "
            "schema_version, latex_header, latex_footer, latex_svg, "
            "sort_field_ordinal, allows_multiple_correct, quick_add, "
            "created_at, updated_at) values (?, ?, 'basic_copy', 'Basic', 1, "
            "NULL, NULL, 0, 0, 0, 0, ?, ?)",
            (copy_id, user_id, NOW, NOW),
        )
        connection.execute(
            "insert into card_templates (template_id, note_type_id, key, name, "
            "ordinal, render, deleted_at, name_fold) values (?, ?, "
            "'basic_forward', 'Forward', 0, ?, NULL, 'forward')",
            (template_id, copy_id, json.dumps({"kind": "basic"})),
        )
        connection.execute(
            "insert into note_type_user_prefs (user_id, note_type_id, hidden, "
            "updated_at) values (?, ?, 1, ?)",
            (user_id, basic_id, NOW),
        )

    command.upgrade(config, "0031_quick_add_materialized_defaults")
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "select quick_add from note_types where note_type_id = ?",
            (copy_id,),
        ).fetchone()[0] == 1
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 30

    command.downgrade(config, "0030_session_soft_delete")
    with sqlite3.connect(path) as connection:
        # The data-only downgrade leaves the mark in place.
        assert connection.execute(
            "select quick_add from note_types where note_type_id = ?",
            (copy_id,),
        ).fetchone()[0] == 1
