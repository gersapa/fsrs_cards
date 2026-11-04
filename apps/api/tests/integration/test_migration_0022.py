"""Migration 0022: the built-in Multiple Choice explanation field."""

from __future__ import annotations

import importlib.util
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa

from tests.support import API_ROOT

MC_ID = UUID("00000000-0000-4000-8000-000000000004")
CLONE_ID = uuid4()
BUILTIN_TEMPLATE_ID = uuid4()
CLONE_TEMPLATE_ID = uuid4()

OLD_ANSWER = "{{front}}\n{{choices}}\n{{correct_answers}}"
NEW_ANSWER = (
    "{{front}}\n{{choices}}\n"
    "Correct answer(s): {{correct_answers}}\n{{explanation}}"
)

MARKER = {
    "kind": "multiple_choice",
    "choice_fields": [f"choice_{index}" for index in range(1, 9)],
    "correct_field": "correct",
}


def _migration():
    path = API_ROOT / "migrations" / "versions" / "0022_mc_explanation.py"
    spec = importlib.util.spec_from_file_location("migration_0022", path)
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
        "meta": sa.Table(
            "library_meta",
            metadata,
            sa.Column("schema_version", sa.Integer(), nullable=False),
        ),
    }


def _field(note_type_id: UUID, ordinal: int, name: str) -> dict[str, object]:
    return {
        "note_type_id": note_type_id,
        "ordinal": ordinal,
        "name": name,
        "field_type": "text",
        "required": False,
        "description": None,
        "font_name": None,
        "font_size": None,
        "html_editor": False,
        "rtl": False,
        "collapsed": False,
        "exclude_from_search": False,
    }


def _fields(note_type_id: UUID) -> list[dict[str, object]]:
    names = ["front"] + [f"choice_{index}" for index in range(1, 9)]
    names.append("correct")
    return [_field(note_type_id, index, name) for index, name in enumerate(names)]


class FakeOp:
    def __init__(self, connection: sa.Connection) -> None:
        self.connection = connection

    def get_bind(self) -> sa.Connection:
        return self.connection

    def execute(self, statement: object) -> object:
        return self.connection.execute(statement)


def test_upgrade_adds_the_field_and_label_to_the_builtin_only(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = sa.create_engine("sqlite://")
    tables = _schema()
    for table in tables.values():
        table.create(engine)
    module = _migration()

    with engine.begin() as connection:
        connection.execute(
            tables["fields"].insert(),
            _fields(MC_ID) + _fields(CLONE_ID),
        )
        connection.execute(
            tables["templates"].insert(),
            [
                {
                    "template_id": BUILTIN_TEMPLATE_ID,
                    "note_type_id": MC_ID,
                    "render": {
                        **MARKER,
                        "question": "{{front}}\n{{choices}}",
                        "answer": OLD_ANSWER,
                    },
                },
                {
                    "template_id": CLONE_TEMPLATE_ID,
                    "note_type_id": CLONE_ID,
                    "render": {
                        **MARKER,
                        "question": "Custom {{front}}",
                        "answer": "Custom back",
                    },
                },
            ],
        )
        connection.execute(
            tables["meta"].insert(), {"schema_version": 21}
        )

        monkeypatch.setattr(module, "op", FakeOp(connection))
        module.upgrade()

        rows = connection.execute(
            sa.select(
                tables["fields"].c.note_type_id,
                tables["fields"].c.ordinal,
                tables["fields"].c.name,
            )
        ).all()
        builtin = [row for row in rows if row.note_type_id == MC_ID]
        clone = [row for row in rows if row.note_type_id == CLONE_ID]
        assert builtin[-1].name == "explanation"
        assert builtin[-1].ordinal == 10
        assert all(row.name != "explanation" for row in clone)

        renders = {
            row["note_type_id"]: row["render"]
            for row in connection.execute(
                sa.select(tables["templates"])
            ).mappings()
        }
        assert renders[MC_ID]["answer"] == NEW_ANSWER
        assert renders[CLONE_ID]["question"] == "Custom {{front}}"
        assert renders[CLONE_ID]["answer"] == "Custom back"
        assert (
            connection.execute(
                sa.select(tables["meta"].c.schema_version)
            ).scalar_one()
            == 22
        )

        # Running the upgrade again must not duplicate the field.
        module.upgrade()
        explanation_count = connection.execute(
            sa.select(sa.func.count())
            .select_from(tables["fields"])
            .where(
                tables["fields"].c.note_type_id == MC_ID,
                tables["fields"].c.name == "explanation",
            )
        ).scalar_one()
        assert explanation_count == 1

        module.downgrade()

        reverted = {
            row["note_type_id"]: row["render"]
            for row in connection.execute(
                sa.select(tables["templates"])
            ).mappings()
        }
        assert reverted[MC_ID]["answer"] == OLD_ANSWER
        assert reverted[CLONE_ID]["answer"] == "Custom back"
        names = {
            row[0]
            for row in connection.execute(
                sa.select(tables["fields"].c.name)
            )
        }
        assert "explanation" not in names
        assert (
            connection.execute(
                sa.select(tables["meta"].c.schema_version)
            ).scalar_one()
            == 21
        )


def test_a_fresh_database_already_has_the_explanation_field() -> None:
    """Migration 0003 seeds the live built-in tuple, so 0022 has nothing to add."""
    engine = sa.create_engine("sqlite://")
    tables = _schema()
    for table in tables.values():
        table.create(engine)
    module = _migration()

    with engine.begin() as connection:
        connection.execute(
            tables["fields"].insert(),
            _fields(MC_ID) + [_field(MC_ID, 10, "explanation")],
        )
        module._add_explanation_field(connection)
        names = [
            row[0]
            for row in connection.execute(
                sa.select(tables["fields"].c.name)
            )
        ]
        assert names.count("explanation") == 1
