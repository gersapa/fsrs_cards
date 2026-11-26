"""Migration 0058: promote the current note types to the shared built-ins."""

from __future__ import annotations

import importlib.util
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa

from tests.support import API_ROOT


def _migration():
    path = (
        API_ROOT
        / "migrations"
        / "versions"
        / "0058_promote_builtin_note_types.py"
    )
    spec = importlib.util.spec_from_file_location("migration_0058", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _tables() -> dict[str, sa.Table]:
    metadata = sa.MetaData()
    return {
        "note_types": sa.Table(
            "note_types",
            metadata,
            sa.Column("note_type_id", sa.Uuid(), primary_key=True),
            sa.Column("key", sa.String(), nullable=False),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("schema_version", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True)),
            sa.Column("updated_at", sa.DateTime(timezone=True)),
            sa.Column("user_id", sa.Uuid()),
            sa.Column("latex_header", sa.Text()),
            sa.Column("latex_footer", sa.Text()),
            sa.Column("latex_svg", sa.Boolean(), nullable=False),
            sa.Column("sort_field_ordinal", sa.Integer(), nullable=False),
            sa.Column(
                "allows_multiple_correct", sa.Boolean(), nullable=False
            ),
            sa.Column("quick_add", sa.Boolean(), nullable=False),
        ),
        "fields": sa.Table(
            "note_type_fields",
            metadata,
            sa.Column("note_type_id", sa.Uuid(), nullable=False),
            sa.Column("ordinal", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("field_type", sa.String(), nullable=False),
            sa.Column("required", sa.Boolean(), nullable=False),
            sa.Column("description", sa.Text()),
            sa.Column("font_name", sa.String()),
            sa.Column("font_size", sa.Integer()),
            sa.Column("html_editor", sa.Boolean(), nullable=False),
            sa.Column("rtl", sa.Boolean(), nullable=False),
            sa.Column("collapsed", sa.Boolean(), nullable=False),
            sa.Column(
                "exclude_from_search", sa.Boolean(), nullable=False
            ),
            sa.PrimaryKeyConstraint("note_type_id", "name"),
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
    }


def _seed_old_builtins(bind: sa.Connection, module) -> None:
    tables = _tables()
    note_types = tables["note_types"]
    fields = tables["fields"]
    templates = tables["templates"]
    now = datetime.now(UTC)
    old_ids = module.TARGET_IDS[:5]
    for note_type_id in old_ids:
        builtin = module.BUILTINS_BY_ID[note_type_id]
        name = (
            "Basic (and reversed card)"
            if note_type_id == module.BASIC_REVERSED_NOTE_TYPE_ID
            else builtin.name
        )
        bind.execute(
            note_types.insert().values(
                note_type_id=builtin.id,
                key=builtin.key,
                name=name,
                schema_version=1,
                created_at=now,
                updated_at=now,
                user_id=None,
                latex_header=builtin.latex_header,
                latex_footer=builtin.latex_footer,
                latex_svg=False,
                sort_field_ordinal=builtin.sort_field_ordinal,
                allows_multiple_correct=False,
                quick_add=builtin.quick_add,
            )
        )
        note_fields = (
            builtin.fields[:2]
            if note_type_id == module.BASIC_NOTE_TYPE_ID
            else builtin.fields
        )
        for ordinal, field in enumerate(note_fields):
            bind.execute(
                fields.insert().values(
                    note_type_id=note_type_id,
                    ordinal=ordinal,
                    name=field.name,
                    field_type=field.field_type,
                    required=field.required,
                    description=None,
                    font_name=None,
                    font_size=None,
                    html_editor=False,
                    rtl=False,
                    collapsed=False,
                    exclude_from_search=False,
                )
            )
        for template in builtin.templates:
            bind.execute(
                templates.insert().values(
                    template_id=template.id,
                    note_type_id=note_type_id,
                    key=template.key,
                    name=template.name,
                    ordinal=template.ordinal,
                    render=template.render,
                )
            )


def test_migration_0058_promotes_shared_builtins_only() -> None:
    module = _migration()
    engine = sa.create_engine("sqlite://")
    tables = _tables()
    for table in tables.values():
        table.create(engine, checkfirst=True)

    user_type_id = uuid4()
    user_template_id = uuid4()
    with engine.begin() as bind:
        _seed_old_builtins(bind, module)
        bind.execute(
            tables["note_types"].insert().values(
                note_type_id=user_type_id,
                key="user_basic",
                name="My Basic",
                schema_version=1,
                created_at=datetime.now(UTC),
                updated_at=datetime.now(UTC),
                user_id=uuid4(),
                latex_header=None,
                latex_footer=None,
                latex_svg=False,
                sort_field_ordinal=0,
                allows_multiple_correct=False,
                quick_add=False,
            )
        )
        bind.execute(
            tables["fields"].insert().values(
                note_type_id=user_type_id,
                ordinal=0,
                name="front",
                field_type="text",
                required=True,
                description=None,
                font_name=None,
                font_size=None,
                html_editor=False,
                rtl=False,
                collapsed=False,
                exclude_from_search=False,
            )
        )
        bind.execute(
            tables["templates"].insert().values(
                template_id=user_template_id,
                note_type_id=user_type_id,
                key="basic_forward",
                name="Forward",
                ordinal=0,
                render={"kind": "basic", "question": "{{front}}", "answer": "{{back}}"},
            )
        )

        module._sync_note_types(bind, datetime.now(UTC))
        module._sync_fields(bind)
        module._sync_templates(bind)

        note_type_rows = {
            row["key"]: row
            for row in bind.execute(sa.select(tables["note_types"])).mappings()
        }
        assert note_type_rows["basic_reversed"]["name"] == "Basic + Reversed"
        assert "basic_user_ai_note" in note_type_rows
        assert "uworld_tests" in note_type_rows
        assert note_type_rows["user_basic"]["name"] == "My Basic"

        field_rows = {
            (row["note_type_id"], row["name"]): row
            for row in bind.execute(sa.select(tables["fields"])).mappings()
        }
        basic_source = field_rows[(module.BASIC_NOTE_TYPE_ID, "source")]
        assert basic_source["font_name"] == "Segoe UI"
        assert (
            field_rows[
                (module.MULTIPLE_CHOICE_NOTE_TYPE_ID, "correct")
            ]["collapsed"]
            == 1
        )
        assert (
            field_rows[
                (module.MULTIPLE_CHOICE_NOTE_TYPE_ID, "correct")
            ]["exclude_from_search"]
            == 1
        )
        assert (
            field_rows[
                (module.UWORLD_QBANK_NOTE_TYPE_ID, "front")
            ]["font_name"]
            == "Segoe UI"
        )
        assert field_rows[(user_type_id, "front")]["font_name"] is None
        assert len(
            [
                row
                for (note_type_id, _name), row in field_rows.items()
                if note_type_id == user_type_id
            ]
        ) == 1

        module._restore_previous(bind)
        restored_types = {
            row["key"]: row
            for row in bind.execute(sa.select(tables["note_types"])).mappings()
        }
        assert "basic_user_ai_note" not in restored_types
        assert "uworld_tests" not in restored_types
        assert restored_types["basic_reversed"]["name"] == "Basic (and reversed card)"
        assert restored_types["user_basic"]["name"] == "My Basic"
        restored_fields = {
            (row["note_type_id"], row["name"])
            for row in bind.execute(sa.select(tables["fields"])).mappings()
        }
        assert (module.BASIC_NOTE_TYPE_ID, "source") not in restored_fields
        assert (user_type_id, "front") in restored_fields
        template_rows = {
            row["template_id"]
            for row in bind.execute(sa.select(tables["templates"])).mappings()
        }
        assert user_template_id in template_rows
