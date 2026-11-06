"""Migration 0032 relaxes the answer field on user-owned basic types."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from uuid import uuid4

from alembic import command

from tests.support import alembic_config, sqlite_url

NOW = "2026-11-01 00:00:00.000000"


def test_0032_clears_required_back_on_owned_basic_type(tmp_path: Path) -> None:
    path = tmp_path / "library.sqlite"
    config = alembic_config(sqlite_url(path))
    command.upgrade(config, "0031_quick_add_materialized_defaults")

    user_id = uuid4().hex
    copy_id = uuid4().hex
    template_id = uuid4().hex
    with sqlite3.connect(path) as connection:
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
        for ordinal, name, required in ((0, "front", 1), (1, "back", 1)):
            connection.execute(
                "insert into note_type_fields (note_type_id, ordinal, name, "
                "field_type, required, description, font_name, font_size, "
                "html_editor, rtl, collapsed, exclude_from_search) values "
                "(?, ?, ?, 'text', ?, NULL, NULL, NULL, 0, 0, 0, 0)",
                (copy_id, ordinal, name, required),
            )

    command.upgrade(config, "0032_optional_basic_copy_back")
    with sqlite3.connect(path) as connection:
        flags = dict(
            connection.execute(
                "select name, required from note_type_fields "
                "where note_type_id = ?",
                (copy_id,),
            ).fetchall()
        )
        assert flags == {"front": 1, "back": 0}
        assert connection.execute(
            "select schema_version from library_meta"
        ).fetchone()[0] == 30
