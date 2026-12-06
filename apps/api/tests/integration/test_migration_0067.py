"""Migration 0067: drop manual note headings from the shared UWorld Qbank back."""

from __future__ import annotations

import importlib.util
from uuid import uuid4

import sqlalchemy as sa

from tests.support import API_ROOT


def _migration():
    path = (
        API_ROOT
        / "migrations"
        / "versions"
        / "0067_note_field_headings.py"
    )
    spec = importlib.util.spec_from_file_location("migration_0067", path)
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
            sa.Column("user_id", sa.Uuid()),
        ),
        "templates": sa.Table(
            "card_templates",
            metadata,
            sa.Column("template_id", sa.Uuid(), primary_key=True),
            sa.Column("note_type_id", sa.Uuid(), nullable=False),
            sa.Column("render", sa.JSON(), nullable=False),
        ),
    }


def _seed_note_type(bind: sa.Connection, note_type_id, *, user_id=None) -> None:
    bind.execute(
        _tables()["note_types"].insert().values(
            note_type_id=note_type_id,
            user_id=user_id,
        )
    )


def _seed_template(bind: sa.Connection, template_id, note_type_id, answer: str) -> None:
    bind.execute(
        _tables()["templates"].insert().values(
            template_id=template_id,
            note_type_id=note_type_id,
            render={"kind": "multiple_choice", "answer": answer},
        )
    )


def _answer(bind: sa.Connection, template_id) -> str:
    templates = _tables()["templates"]
    row = (
        bind.execute(
            sa.select(templates.c.render).where(
                templates.c.template_id == template_id
            )
        )
        .mappings()
        .one()
    )
    return str(row["render"]["answer"])


def test_migration_0067_rewrites_shared_builtin_only() -> None:
    module = _migration()
    engine = sa.create_engine("sqlite://")
    tables = _tables()
    for table in tables.values():
        table.create(engine, checkfirst=True)

    shared_note_type = uuid4()
    copied_note_type = uuid4()
    copied_template = uuid4()

    with engine.begin() as bind:
        _seed_note_type(bind, shared_note_type, user_id=None)
        _seed_template(
            bind,
            module.UWORLD_QBANK_TEMPLATE_ID,
            shared_note_type,
            module.UWORLD_QBANK_BACK_BEFORE,
        )
        # A user-owned copy may hold the very same old text; it must not move.
        _seed_note_type(bind, copied_note_type, user_id=uuid4())
        _seed_template(
            bind,
            copied_template,
            copied_note_type,
            module.UWORLD_QBANK_BACK_BEFORE,
        )

        module._apply(
            bind,
            before=module.UWORLD_QBANK_BACK_BEFORE,
            after=module.UWORLD_QBANK_BACK_AFTER,
        )
        assert (
            _answer(bind, module.UWORLD_QBANK_TEMPLATE_ID)
            == module.UWORLD_QBANK_BACK_AFTER
        )
        assert _answer(bind, copied_template) == module.UWORLD_QBANK_BACK_BEFORE

        module._apply(
            bind,
            before=module.UWORLD_QBANK_BACK_AFTER,
            after=module.UWORLD_QBANK_BACK_BEFORE,
        )
        assert (
            _answer(bind, module.UWORLD_QBANK_TEMPLATE_ID)
            == module.UWORLD_QBANK_BACK_BEFORE
        )
        assert _answer(bind, copied_template) == module.UWORLD_QBANK_BACK_BEFORE


def test_migration_0067_is_a_noop_on_a_fresh_database() -> None:
    module = _migration()
    engine = sa.create_engine("sqlite://")
    tables = _tables()
    for table in tables.values():
        table.create(engine, checkfirst=True)

    with engine.begin() as bind:
        _seed_note_type(bind, uuid4(), user_id=None)
        module._apply(
            bind,
            before=module.UWORLD_QBANK_BACK_BEFORE,
            after=module.UWORLD_QBANK_BACK_AFTER,
        )
        assert (
            bind.execute(sa.select(sa.func.count()).select_from(tables["templates"]))
            .scalar_one()
            == 0
        )


def test_migration_0067_metadata() -> None:
    module = _migration()
    assert module.revision == "0067_note_field_headings"
    assert module.down_revision == "0066_revision_simulator_defaults"
    assert module.UWORLD_QBANK_BACK_AFTER != module.UWORLD_QBANK_BACK_BEFORE
    assert "<h2>" not in module.UWORLD_QBANK_BACK_AFTER
