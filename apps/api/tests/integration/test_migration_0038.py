"""Migration 0038: the built-in Cloze back-extra field."""

from __future__ import annotations

import importlib.util
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa

from tests.support import API_ROOT

CLOZE_ID = UUID("00000000-0000-4000-8000-000000000003")
CLONE_ID = uuid4()
BUILTIN_TEMPLATE_ID = uuid4()
CLONE_TEMPLATE_ID = uuid4()

BACK_EXTRA = "back_extra"
BUILTIN_RENDER = {"kind": "cloze", "field": "text"}
CLONE_RENDER = {"kind": "cloze", "field": "body", "css": ".card { color: red; }"}


def _migration():
    path = API_ROOT / "migrations" / "versions" / "0038_cloze_back_extra.py"
    spec = importlib.util.spec_from_file_location("migration_0038", path)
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


def _field(
    note_type_id: UUID, ordinal: int, name: str, required: bool
) -> dict[str, object]:
    return {
        "note_type_id": note_type_id,
        "ordinal": ordinal,
        "name": name,
        "field_type": "text",
        "required": required,
        "description": None,
        "font_name": None,
        "font_size": None,
        "html_editor": False,
        "rtl": False,
        "collapsed": False,
        "exclude_from_search": False,
    }


class FakeOp:
    def __init__(self, connection: sa.Connection) -> None:
        self.connection = connection

    def get_bind(self) -> sa.Connection:
        return self.connection

    def execute(self, statement: object) -> object:
        return self.connection.execute(statement)


def test_upgrade_adds_back_extra_to_the_builtin_only(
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
            [
                _field(CLOZE_ID, 0, "text", True),
                _field(CLONE_ID, 0, "body", True),
            ],
        )
        connection.execute(
            tables["templates"].insert(),
            [
                {
                    "template_id": BUILTIN_TEMPLATE_ID,
                    "note_type_id": CLOZE_ID,
                    "render": BUILTIN_RENDER,
                },
                {
                    "template_id": CLONE_TEMPLATE_ID,
                    "note_type_id": CLONE_ID,
                    "render": CLONE_RENDER,
                },
            ],
        )
        connection.execute(tables["meta"].insert(), {"schema_version": 35})

        monkeypatch.setattr(module, "op", FakeOp(connection))
        module.upgrade()

        rows = connection.execute(
            sa.select(
                tables["fields"].c.note_type_id,
                tables["fields"].c.ordinal,
                tables["fields"].c.name,
                tables["fields"].c.required,
            )
        ).all()
        builtin = [row for row in rows if row.note_type_id == CLOZE_ID]
        clone = [row for row in rows if row.note_type_id == CLONE_ID]
        assert [(row.name, row.ordinal, row.required) for row in builtin] == [
            ("text", 0, True),
            (BACK_EXTRA, 1, False),
        ]
        assert [row.name for row in clone] == ["body"]

        renders = {
            row["note_type_id"]: row["render"]
            for row in connection.execute(
                sa.select(tables["templates"])
            ).mappings()
        }
        assert renders[CLOZE_ID]["extra_field"] == BACK_EXTRA
        assert renders[CLONE_ID] == CLONE_RENDER
        assert (
            connection.execute(
                sa.select(tables["meta"].c.schema_version)
            ).scalar_one()
            == 36
        )

        # Running the upgrade again must not duplicate the field.
        module.upgrade()
        count = connection.execute(
            sa.select(sa.func.count())
            .select_from(tables["fields"])
            .where(
                tables["fields"].c.note_type_id == CLOZE_ID,
                tables["fields"].c.name == BACK_EXTRA,
            )
        ).scalar_one()
        assert count == 1

        module.downgrade()

        reverted = {
            row["note_type_id"]: row["render"]
            for row in connection.execute(
                sa.select(tables["templates"])
            ).mappings()
        }
        assert "extra_field" not in reverted[CLOZE_ID]
        assert reverted[CLONE_ID] == CLONE_RENDER
        names = {
            row[0]
            for row in connection.execute(
                sa.select(tables["fields"].c.name)
            )
        }
        assert BACK_EXTRA not in names
        assert (
            connection.execute(
                sa.select(tables["meta"].c.schema_version)
            ).scalar_one()
            == 35
        )


def test_upgrade_keeps_an_existing_extra_field_name(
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
            [
                _field(CLOZE_ID, 0, "text", True),
                _field(CLOZE_ID, 1, "notes", False),
            ],
        )
        connection.execute(
            tables["templates"].insert(),
            {
                "template_id": BUILTIN_TEMPLATE_ID,
                "note_type_id": CLOZE_ID,
                "render": {**BUILTIN_RENDER, "extra_field": "notes"},
            },
        )
        connection.execute(tables["meta"].insert(), {"schema_version": 35})

        monkeypatch.setattr(module, "op", FakeOp(connection))
        module.upgrade()

        render = connection.execute(
            sa.select(tables["templates"].c.render)
        ).scalar_one()
        assert render["extra_field"] == "notes"
        names = {
            row[0]
            for row in connection.execute(
                sa.select(tables["fields"].c.name)
            )
        }
        # The stock field is still available in Fields, but the customized
        # answer-extra binding is not overwritten.
        assert BACK_EXTRA in names


def test_fresh_database_is_a_no_op(monkeypatch: pytest.MonkeyPatch) -> None:
    engine = sa.create_engine("sqlite://")
    tables = _schema()
    for table in tables.values():
        table.create(engine)
    module = _migration()

    with engine.begin() as connection:
        connection.execute(tables["meta"].insert(), {"schema_version": 35})

        monkeypatch.setattr(module, "op", FakeOp(connection))
        module.upgrade()

        assert (
            connection.execute(
                sa.select(tables["meta"].c.schema_version)
            ).scalar_one()
            == 36
        )
