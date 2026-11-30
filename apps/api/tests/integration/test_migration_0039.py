"""Migration 0039: the built-in Image Occlusion note type."""

from __future__ import annotations

import importlib.util
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa

from tests.support import API_ROOT

IO_ID = UUID("00000000-0000-4000-8000-000000000007")


def _migration():
    path = API_ROOT / "migrations" / "versions" / "0039_image_occlusion.py"
    spec = importlib.util.spec_from_file_location("migration_0039", path)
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
        "card_definitions": sa.Table(
            "card_definitions",
            metadata,
            sa.Column("note_id", sa.Uuid(), nullable=False),
            sa.Column("fsrs_card_id", sa.Uuid(), nullable=False),
        ),
        "cards": sa.Table(
            "cards",
            metadata,
            sa.Column("card_id", sa.Uuid(), primary_key=True),
        ),
        "review_logs": sa.Table(
            "review_logs", metadata, sa.Column("card_id", sa.Uuid())
        ),
        "card_suspensions": sa.Table(
            "card_suspensions", metadata, sa.Column("card_id", sa.Uuid())
        ),
        "card_flags": sa.Table(
            "card_flags", metadata, sa.Column("card_id", sa.Uuid())
        ),
        "card_burials": sa.Table(
            "card_burials", metadata, sa.Column("card_id", sa.Uuid())
        ),
        "card_priorities": sa.Table(
            "card_priorities", metadata, sa.Column("card_id", sa.Uuid())
        ),
        "note_options": sa.Table(
            "note_options", metadata, sa.Column("note_id", sa.Uuid())
        ),
        "note_type_user_prefs": sa.Table(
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


def test_upgrade_seeds_the_builtin_and_downgrade_removes_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = sa.create_engine("sqlite://")
    tables = _schema()
    for table in tables.values():
        table.create(engine)
    module = _migration()
    note_id = uuid4()
    card_id = uuid4()

    with engine.begin() as connection:
        connection.execute(tables["meta"].insert(), {"schema_version": 36})
        connection.execute(
            tables["notes"].insert(),
            {"note_id": note_id, "note_type_id": IO_ID},
        )
        connection.execute(
            tables["card_definitions"].insert(),
            {"note_id": note_id, "fsrs_card_id": card_id},
        )
        connection.execute(tables["cards"].insert(), {"card_id": card_id})

        monkeypatch.setattr(module, "op", FakeOp(connection))
        module.upgrade()

        note_types = connection.execute(
            sa.select(
                tables["note_types"].c.key,
                tables["note_types"].c.name,
                tables["note_types"].c.user_id,
                tables["note_types"].c.sort_field_ordinal,
            )
        ).all()
        assert [tuple(row) for row in note_types] == [
            ("image_occlusion", "Image Occlusion", None, 2)
        ]
        fields = connection.execute(
            sa.select(
                tables["fields"].c.ordinal,
                tables["fields"].c.name,
                tables["fields"].c.required,
                tables["fields"].c.exclude_from_search,
            ).order_by(tables["fields"].c.ordinal)
        ).all()
        assert [tuple(row) for row in fields] == [
            (0, "occlusion", True, True),
            (1, "image", True, False),
            (2, "header", False, False),
            (3, "back_extra", False, False),
            (4, "comments", False, False),
            (5, "source", False, False),
        ]
        templates = connection.execute(
            sa.select(tables["templates"].c.key, tables["templates"].c.render)
        ).all()
        assert len(templates) == 1
        assert templates[0].key == "occlusion"
        assert templates[0].render["kind"] == "image_occlusion"
        assert templates[0].render["image_field"] == "image"
        assert (
            connection.execute(
                sa.select(tables["meta"].c.schema_version)
            ).scalar_one()
            == 37
        )

        # Running the upgrade again must not duplicate the note type.
        module.upgrade()
        assert (
            connection.execute(
                sa.select(sa.func.count()).select_from(tables["note_types"])
            ).scalar_one()
            == 1
        )

        module.downgrade()

        assert (
            connection.execute(
                sa.select(sa.func.count()).select_from(tables["note_types"])
            ).scalar_one()
            == 0
        )
        assert (
            connection.execute(
                sa.select(sa.func.count()).select_from(tables["notes"])
            ).scalar_one()
            == 0
        )
        assert (
            connection.execute(
                sa.select(sa.func.count()).select_from(tables["cards"])
            ).scalar_one()
            == 0
        )
        assert (
            connection.execute(
                sa.select(tables["meta"].c.schema_version)
            ).scalar_one()
            == 36
        )
