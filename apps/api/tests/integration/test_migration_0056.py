"""Migration 0056: FrontSide in the shared built-in basic back templates."""

from __future__ import annotations

import importlib.util
from uuid import UUID, uuid4

import sqlalchemy as sa

from tests.support import API_ROOT

FORWARD_ID = UUID("00000000-0000-4000-8000-000000001101")
REVERSE_ID = UUID("00000000-0000-4000-8000-000000001202")
TYPED_ID = UUID("00000000-0000-4000-8000-000000001601")
CUSTOMIZED_ID = UUID("00000000-0000-4000-8000-000000001201")
CLONE_ID = uuid4()


def _migration():
    path = (
        API_ROOT
        / "migrations"
        / "versions"
        / "0056_basic_back_front_side.py"
    )
    spec = importlib.util.spec_from_file_location("migration_0056", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _render(answer: str) -> dict[str, object]:
    return {
        "kind": "basic",
        "question": "{{front}}",
        "answer": answer,
    }


def test_migration_0056_rewrites_shared_basics_only() -> None:
    module = _migration()
    engine = sa.create_engine("sqlite://")
    metadata = sa.MetaData()
    templates = sa.Table(
        "card_templates",
        metadata,
        sa.Column("template_id", sa.Uuid(), primary_key=True),
        sa.Column("render", sa.JSON(), nullable=False),
    )
    metadata.create_all(engine)

    with engine.begin() as bind:
        bind.execute(
            templates.insert(),
            [
                {"template_id": FORWARD_ID, "render": _render("{{back}}")},
                {"template_id": REVERSE_ID, "render": _render("{{front}}")},
                {"template_id": TYPED_ID, "render": _render("{{back}}")},
                {
                    "template_id": CUSTOMIZED_ID,
                    "render": _render("Custom {{back}}"),
                },
                {"template_id": CLONE_ID, "render": _render("{{back}}")},
            ],
        )

        module._rewrite(bind, reverse=False)
        stored = {
            row.template_id: row.render
            for row in bind.execute(sa.select(templates))
        }
        assert stored[FORWARD_ID]["answer"] == module.BASIC_BACK
        assert stored[REVERSE_ID]["answer"] == module.BASIC_REVERSE_BACK
        assert stored[TYPED_ID]["answer"] == module.BASIC_BACK
        assert stored[CUSTOMIZED_ID]["answer"] == "Custom {{back}}"
        assert stored[CLONE_ID]["answer"] == "{{back}}"

        module._rewrite(bind, reverse=True)
        reverted = {
            row.template_id: row.render
            for row in bind.execute(sa.select(templates))
        }
        assert reverted[FORWARD_ID]["answer"] == "{{back}}"
        assert reverted[REVERSE_ID]["answer"] == "{{front}}"
        assert reverted[TYPED_ID]["answer"] == "{{back}}"
        assert reverted[CUSTOMIZED_ID]["answer"] == "Custom {{back}}"
        assert reverted[CLONE_ID]["answer"] == "{{back}}"
