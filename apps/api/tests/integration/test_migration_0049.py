"""Migration 0049: the built-in Uworld Qbank note type."""

from __future__ import annotations

import importlib.util
from datetime import UTC, datetime

import pytest
import sqlalchemy as sa

from fsrs_cards_api.modules.content.note_types import (
    NOTE_TYPE_SCHEMA_VERSION,
    UWORLD_QBANK_NOTE_TYPE_ID,
    UWORLD_QBANK_TEMPLATE_ID,
    note_type_by_key,
)
from tests.support import API_ROOT


def _migration():
    path = API_ROOT / "migrations" / "versions" / "0049_uworld_qbank.py"
    spec = importlib.util.spec_from_file_location("migration_0049", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _schema() -> dict[str, sa.Table]:
    metadata = sa.MetaData()
    return {
        "note_types": sa.Table(
            "note_types",
            metadata,
            sa.Column("note_type_id", sa.Uuid(), primary_key=True),
            sa.Column("user_id", sa.Uuid()),
            sa.Column("key", sa.String(), nullable=False),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("schema_version", sa.Integer(), nullable=False),
            sa.Column("latex_header", sa.Text()),
            sa.Column("latex_footer", sa.Text()),
            sa.Column("latex_svg", sa.Boolean(), nullable=False),
            sa.Column("sort_field_ordinal", sa.Integer(), nullable=False),
            sa.Column("allows_multiple_correct", sa.Boolean(), nullable=False),
            sa.Column("quick_add", sa.Boolean(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        ),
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
            sa.Column("key", sa.String(), nullable=False),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("ordinal", sa.Integer(), nullable=False),
            sa.Column("render", sa.JSON(), nullable=False),
        ),
        "meta": sa.Table(
            "library_meta",
            metadata,
            sa.Column("schema_version", sa.Integer(), nullable=False),
        ),
        "notes": sa.Table(
            "notes",
            metadata,
            sa.Column("note_id", sa.Uuid(), primary_key=True),
            sa.Column("note_type_id", sa.Uuid(), nullable=False),
        ),
        "prefs": sa.Table(
            "note_type_user_prefs",
            metadata,
            sa.Column("note_type_id", sa.Uuid(), primary_key=True),
        ),
    }


class FakeOp:
    def __init__(self, connection: sa.Connection) -> None:
        self.connection = connection

    def get_bind(self) -> sa.Connection:
        return self.connection

    def execute(self, statement: object) -> object:
        return self.connection.execute(statement)

    def bulk_insert(self, table: sa.TableClause, rows: list[dict]) -> object:
        return self.connection.execute(table.insert(), rows)


def _uworld_row(tables: dict[str, sa.Table]) -> dict:
    return {
        "note_type_id": UWORLD_QBANK_NOTE_TYPE_ID,
        "user_id": None,
        "key": "uworld_qbank",
        "name": "Uworld Qbank",
        "schema_version": NOTE_TYPE_SCHEMA_VERSION,
        "latex_header": None,
        "latex_footer": None,
        "latex_svg": False,
        "sort_field_ordinal": 99,
        "allows_multiple_correct": True,
        "quick_add": True,
        "created_at": datetime.now(UTC),
        "updated_at": datetime.now(UTC),
    }


def _assert_uworld_seeded(connection: sa.Connection, tables: dict[str, sa.Table]) -> None:
    row = connection.execute(sa.select(tables["note_types"])).one()
    assert row.note_type_id == UWORLD_QBANK_NOTE_TYPE_ID
    assert row.user_id is None
    assert row.key == "uworld_qbank"
    assert row.name == "Uworld Qbank"
    assert row.sort_field_ordinal == 0
    assert row.quick_add is False
    assert row.allows_multiple_correct is False
    fields = connection.execute(
        sa.select(
            tables["fields"].c.name,
            tables["fields"].c.required,
            tables["fields"].c.collapsed,
            tables["fields"].c.exclude_from_search,
        ).order_by(tables["fields"].c.ordinal)
    ).all()
    assert len(fields) == 21
    assert tuple(fields[0]) == ("front", True, False, False)
    assert ("correct", False, True, True) in [tuple(field) for field in fields]
    template = connection.execute(sa.select(tables["templates"])).one()
    assert template.key == "mc_single"
    assert template.render["kind"] == "multiple_choice"
    assert "{{tag:uworld::subject}}" in template.render["answer"]


def test_upgrade_seeds_updates_and_downgrade_removes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = sa.create_engine("sqlite://")
    tables = _schema()
    for table in tables.values():
        table.create(engine)
    module = _migration()

    with engine.begin() as connection:
        connection.execute(tables["meta"].insert(), {"schema_version": 46})
        monkeypatch.setattr(module, "op", FakeOp(connection))

        module.upgrade()
        _assert_uworld_seeded(connection, tables)
        assert connection.execute(
            sa.select(tables["meta"].c.schema_version)
        ).scalar_one() == 47

        # Running the upgrade again must not duplicate the type.
        module.upgrade()
        assert connection.execute(
            sa.select(sa.func.count()).select_from(tables["note_types"])
        ).scalar_one() == 1
        assert connection.execute(
            sa.select(sa.func.count()).select_from(tables["fields"])
        ).scalar_one() == 21
        assert connection.execute(
            sa.select(sa.func.count()).select_from(tables["templates"])
        ).scalar_one() == 1

        module.downgrade()
        assert connection.execute(
            sa.select(sa.func.count()).select_from(tables["note_types"])
        ).scalar_one() == 0
        assert connection.execute(
            sa.select(tables["meta"].c.schema_version)
        ).scalar_one() == 46


def test_upgrade_brings_a_pre_seeded_row_current(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = sa.create_engine("sqlite://")
    tables = _schema()
    for table in tables.values():
        table.create(engine)
    module = _migration()
    note_type = note_type_by_key("uworld_qbank")
    assert note_type is not None

    with engine.begin() as connection:
        connection.execute(tables["meta"].insert(), {"schema_version": 46})
        connection.execute(tables["note_types"].insert(), _uworld_row(tables))
        for ordinal, field in enumerate(note_type.fields):
            connection.execute(
                tables["fields"].insert(),
                {
                    "note_type_id": UWORLD_QBANK_NOTE_TYPE_ID,
                    "ordinal": ordinal,
                    "name": field.name,
                    "field_type": field.field_type,
                    "required": field.required,
                    "description": None,
                    "font_name": None,
                    "font_size": None,
                    "html_editor": False,
                    "rtl": False,
                    "collapsed": False,
                    "exclude_from_search": False,
                },
            )
        connection.execute(
            tables["templates"].insert(),
            {
                "template_id": UWORLD_QBANK_TEMPLATE_ID,
                "note_type_id": UWORLD_QBANK_NOTE_TYPE_ID,
                "key": "mc_single",
                "name": "Multiple Choice",
                "ordinal": 0,
                "render": {},
            },
        )
        monkeypatch.setattr(module, "op", FakeOp(connection))

        module.upgrade()
        _assert_uworld_seeded(connection, tables)
