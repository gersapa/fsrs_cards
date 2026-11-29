"""Migration 0064: source field on every built-in and source after the back."""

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
        / "0064_source_field_after_back.py"
    )
    spec = importlib.util.spec_from_file_location("migration_0064", path)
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


def _insert_note_type(bind: sa.Connection, module, builtin, *, user_id=None) -> None:
    now = datetime.now(UTC)
    bind.execute(
        _tables()["note_types"].insert().values(
            note_type_id=builtin.id,
            key=builtin.key,
            name=builtin.name,
            schema_version=1,
            created_at=now,
            updated_at=now,
            user_id=user_id,
            latex_header=builtin.latex_header,
            latex_footer=builtin.latex_footer,
            latex_svg=builtin.latex_svg,
            sort_field_ordinal=builtin.sort_field_ordinal,
            allows_multiple_correct=builtin.allows_multiple_correct,
            quick_add=builtin.quick_add,
        )
    )


def _seed(bind: sa.Connection, module, user_template_id, user_type_id) -> None:
    tables = _tables()
    fields = tables["fields"]
    templates = tables["templates"]
    for builtin in module.BUILTIN_NOTE_TYPES:
        _insert_note_type(bind, module, builtin)
        ordinal = 0
        for field in builtin.fields:
            if (
                field.name == module.SOURCE_FIELD
                and builtin.id in module.SOURCE_FIELD_NEW_IDS
            ):
                continue
            bind.execute(
                fields.insert().values(
                    note_type_id=builtin.id,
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
            ordinal += 1
        for template in builtin.templates:
            render = dict(template.render)
            answer = render.get("answer")
            if isinstance(answer, str) and answer.endswith(module.SOURCE_SUFFIX):
                render["answer"] = answer[: -len(module.SOURCE_SUFFIX)]
            if template.id == module.UWORLD_TESTS_TEMPLATE_ID:
                render["answer"] = module.UWORLD_TESTS_BACK_BEFORE
            bind.execute(
                templates.insert().values(
                    template_id=template.id,
                    note_type_id=builtin.id,
                    key=template.key,
                    name=template.name,
                    ordinal=template.ordinal,
                    render=render,
                )
            )

    # A user-owned copy keeps its old field set and template.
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
        fields.insert().values(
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
        templates.insert().values(
            template_id=user_template_id,
            note_type_id=user_type_id,
            key="basic_forward",
            name="Forward",
            ordinal=0,
            render={"kind": "basic", "question": "{{front}}", "answer": "{{back}}"},
        )
    )


def test_migration_0064_adds_source_and_updates_shared_builtins_only() -> None:
    module = _migration()
    engine = sa.create_engine("sqlite://")
    tables = _tables()
    for table in tables.values():
        table.create(engine, checkfirst=True)

    user_type_id = uuid4()
    user_template_id = uuid4()
    with engine.begin() as bind:
        _seed(bind, module, user_template_id, user_type_id)
        ids = module._shared_builtin_ids(bind)
        module._add_source_fields(bind, ids)
        module._sync_templates(bind, ids)

        fields = {
            (row["note_type_id"], row["name"]): row
            for row in bind.execute(sa.select(tables["fields"])).mappings()
        }
        assert fields[
            (module.BASIC_REVERSED_NOTE_TYPE_ID, "source")
        ]["ordinal"] == 2
        assert fields[
            (module.BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID, "source")
        ]["ordinal"] == 2
        assert fields[
            (module.BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID, "add_reverse")
        ]["ordinal"] == 3
        assert fields[(module.CLOZE_NOTE_TYPE_ID, "source")]["ordinal"] == 2
        assert fields[
            (module.MULTIPLE_CHOICE_NOTE_TYPE_ID, "source")
        ]["ordinal"] == 9
        assert fields[
            (module.IMAGE_OCCLUSION_NOTE_TYPE_ID, "source")
        ]["ordinal"] == 5
        assert (user_type_id, "source") not in fields

        templates = {
            row["template_id"]: row
            for row in bind.execute(sa.select(tables["templates"])).mappings()
        }
        def _template_id(key: str, ordinal: int = 0):
            builtin = next(
                item for item in module.BUILTIN_NOTE_TYPES if item.key == key
            )
            return builtin.templates[ordinal].id

        for template_id in (
            _template_id("basic"),
            _template_id("basic_reversed", 1),
            _template_id("basic_type_in_answer"),
            _template_id("multiple_choice"),
            _template_id("uworld_qbank"),
            _template_id("basic_user_ai_note"),
        ):
            assert templates[template_id]["render"]["answer"].endswith(
                module.SOURCE_SUFFIX
            )
        uworld_tests = templates[
            _template_id("uworld_tests")
        ]["render"]["answer"]
        assert uworld_tests.endswith(module.SOURCE_SUFFIX)
        assert uworld_tests.count("{{source}}") == 1
        assert templates[user_template_id]["render"]["answer"] == "{{back}}"

        module._strip_source_suffix(bind, ids)
        module._restore_uworld_tests(bind)
        module._remove_source_fields(bind, ids)
        restored = {
            (row["note_type_id"], row["name"]): row
            for row in bind.execute(sa.select(tables["fields"])).mappings()
        }
        for note_type_id in module.SOURCE_FIELD_NEW_IDS:
            assert (note_type_id, "source") not in restored
        assert (
            restored[
                (module.BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID, "add_reverse")
            ]["ordinal"]
            == 2
        )
        assert (user_type_id, "front") in restored
        restored_templates = {
            row["template_id"]: row
            for row in bind.execute(sa.select(tables["templates"])).mappings()
        }
        assert (
            restored_templates[module.UWORLD_TESTS_TEMPLATE_ID]["render"][
                "answer"
            ]
            == module.UWORLD_TESTS_BACK_BEFORE
        )
        assert restored_templates[user_template_id]["render"]["answer"] == "{{back}}"
