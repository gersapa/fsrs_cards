"""The 0018 data conversion for legacy Multiple Choice libraries."""

from __future__ import annotations

import importlib.util
from uuid import UUID

import pytest
import sqlalchemy as sa

from tests.support import API_ROOT

MC_ID = UUID("00000000-0000-4000-8000-000000000004")
USER_ID = UUID("11111111-1111-4111-8111-111111111111")
TEMPLATE_ID = UUID("22222222-2222-4222-8222-222222222222")
NOTE_ID = UUID("33333333-3333-4333-8333-333333333333")


def _migration():
    path = API_ROOT / "migrations" / "versions" / "0018_field_multiple_choice.py"
    spec = importlib.util.spec_from_file_location("migration_0018", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _schema() -> dict[str, sa.Table]:
    metadata = sa.MetaData()
    return {
        "fields": sa.Table(
            "note_type_fields",
            metadata,
            sa.Column("note_type_id", sa.Uuid(), primary_key=True),
            sa.Column("ordinal", sa.Integer(), primary_key=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("field_type", sa.String(), nullable=False),
            sa.Column("required", sa.Boolean(), nullable=False),
            sa.Column("description", sa.Text()),
            sa.Column("font_name", sa.String()),
            sa.Column("font_size", sa.Integer()),
            sa.Column("html_editor", sa.Boolean(), nullable=False),
            sa.Column("rtl", sa.Boolean(), nullable=False),
            sa.Column("collapsed", sa.Boolean(), nullable=False),
            sa.Column("exclude_from_search", sa.Boolean(), nullable=False),
        ),
        "templates": sa.Table(
            "card_templates",
            metadata,
            sa.Column("template_id", sa.Uuid(), primary_key=True),
            sa.Column("note_type_id", sa.Uuid(), nullable=False),
            sa.Column("render", sa.JSON(), nullable=False),
        ),
        "notes": sa.Table(
            "notes",
            metadata,
            sa.Column("note_id", sa.Uuid(), primary_key=True),
            sa.Column("user_id", sa.Uuid(), nullable=False),
            sa.Column("note_type_id", sa.Uuid(), nullable=False),
            sa.Column("fields", sa.JSON(), nullable=False),
        ),
        "options": sa.Table(
            "note_options",
            metadata,
            sa.Column("user_id", sa.Uuid(), primary_key=True),
            sa.Column("note_id", sa.Uuid(), primary_key=True),
            sa.Column("position", sa.Integer(), primary_key=True),
            sa.Column("text", sa.String(), nullable=False),
            sa.Column("is_correct", sa.Boolean(), nullable=False),
            sa.Column("deleted_at", sa.DateTime(timezone=True)),
        ),
        "prefs": sa.Table(
            "note_type_user_prefs",
            metadata,
            sa.Column("user_id", sa.Uuid(), primary_key=True),
            sa.Column("note_type_id", sa.Uuid(), primary_key=True),
            sa.Column("allows_multiple_correct", sa.Boolean()),
            sa.Column("hidden", sa.Boolean(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        ),
    }


def test_converts_a_legacy_multiple_choice_type(monkeypatch: pytest.MonkeyPatch) -> None:
    engine = sa.create_engine("sqlite://")
    tables = _schema()
    tables["fields"].create(engine)
    tables["templates"].create(engine)
    tables["notes"].create(engine)
    tables["options"].create(engine)
    tables["prefs"].create(engine)
    with engine.begin() as connection:
        connection.execute(
            tables["fields"].insert(),
            [
                {
                    "note_type_id": MC_ID,
                    "ordinal": 0,
                    "name": "prompt",
                    "field_type": "text",
                    "required": True,
                    "description": None,
                    "font_name": None,
                    "font_size": None,
                    "html_editor": False,
                    "rtl": False,
                    "collapsed": False,
                    "exclude_from_search": False,
                }
            ],
        )
        connection.execute(
            tables["templates"].insert(),
            [
                {
                    "template_id": TEMPLATE_ID,
                    "note_type_id": MC_ID,
                    "render": {
                        "kind": "multiple_choice",
                        "question": "{{prompt}}",
                    },
                }
            ],
        )
        connection.execute(
            tables["notes"].insert(),
            [
                {
                    "note_id": NOTE_ID,
                    "user_id": USER_ID,
                    "note_type_id": MC_ID,
                    "fields": {
                        "schema_version": 1,
                        "values": {"prompt": "Pick one"},
                    },
                }
            ],
        )
        connection.execute(
            tables["options"].insert(),
            [
                {
                    "user_id": USER_ID,
                    "note_id": NOTE_ID,
                    "position": 0,
                    "text": "Yes",
                    "is_correct": True,
                    "deleted_at": None,
                },
                {
                    "user_id": USER_ID,
                    "note_id": NOTE_ID,
                    "position": 2,
                    "text": "No",
                    "is_correct": False,
                    "deleted_at": None,
                },
            ],
        )

        module = _migration()

        class FakeOp:
            def get_bind(self):
                return connection

        monkeypatch.setattr(module, "op", FakeOp())
        module._convert_multiple_choice()

        names = {
            row[0]
            for row in connection.execute(
                sa.text("SELECT name FROM note_type_fields")
            )
        }
        assert "prompt" not in names
        assert {"front", "choice_1", "choice_2", "choice_8", "correct"} <= names
        render = connection.execute(
            sa.select(tables["templates"].c.render)
        ).scalar_one()
        assert render["question"] == "{{front}}"
        assert render["correct_field"] == "correct"
        assert render["choice_fields"][0] == "choice_1"
        fields = connection.execute(
            sa.select(tables["notes"].c.fields)
        ).scalar_one()["values"]
        assert fields["front"] == "Pick one"
        assert fields["choice_1"] == "Yes"
        assert fields["choice_3"] == "No"
        assert fields["correct"] == "a"
        assert "prompt" not in fields
        # The option rows are the mirror and must not be rewritten.
        options = connection.execute(
            sa.select(
                tables["options"].c.position,
                tables["options"].c.text,
            ).order_by(tables["options"].c.position)
        ).all()
        assert options == [(0, "Yes"), (2, "No")]


def test_multi_correct_legacy_notes_enable_the_per_user_flag(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = sa.create_engine("sqlite://")
    tables = _schema()
    for name in ("fields", "templates", "notes", "options", "prefs"):
        tables[name].create(engine)
    with engine.begin() as connection:
        connection.execute(
            tables["fields"].insert(),
            [
                {
                    "note_type_id": MC_ID,
                    "ordinal": 0,
                    "name": "prompt",
                    "field_type": "text",
                    "required": True,
                    "description": None,
                    "font_name": None,
                    "font_size": None,
                    "html_editor": False,
                    "rtl": False,
                    "collapsed": False,
                    "exclude_from_search": False,
                }
            ],
        )
        connection.execute(
            tables["templates"].insert(),
            [
                {
                    "template_id": TEMPLATE_ID,
                    "note_type_id": MC_ID,
                    "render": {
                        "kind": "multiple_choice",
                        "question": "{{prompt}}",
                    },
                }
            ],
        )
        connection.execute(
            tables["notes"].insert(),
            [
                {
                    "note_id": NOTE_ID,
                    "user_id": USER_ID,
                    "note_type_id": MC_ID,
                    "fields": {
                        "schema_version": 1,
                        "values": {"prompt": "Pick two"},
                    },
                }
            ],
        )
        connection.execute(
            tables["options"].insert(),
            [
                {
                    "user_id": USER_ID,
                    "note_id": NOTE_ID,
                    "position": position,
                    "text": text,
                    "is_correct": correct,
                    "deleted_at": None,
                }
                for position, text, correct in (
                    (0, "A", True),
                    (1, "B", True),
                )
            ],
        )

        module = _migration()

        class FakeOp:
            def get_bind(self):
                return connection

        monkeypatch.setattr(module, "op", FakeOp())
        module._convert_multiple_choice()

        pref = connection.execute(
            sa.select(tables["prefs"].c.allows_multiple_correct)
        ).scalar_one()
        assert pref
        fields = connection.execute(
            sa.select(tables["notes"].c.fields)
        ).scalar_one()["values"]
        assert fields["correct"] == "a,b"
