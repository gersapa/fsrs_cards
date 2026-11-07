"""The 0019 template update for template-driven Multiple Choice."""

from __future__ import annotations

import importlib.util
from uuid import UUID, uuid4

import sqlalchemy as sa

from tests.support import API_ROOT

MC_ID = UUID("00000000-0000-4000-8000-000000000004")
COPY_ID = uuid4()
CUSTOMIZED_ID = uuid4()
LEGACY_ID = uuid4()
TEMPLATE_IDS = [uuid4(), uuid4(), uuid4(), uuid4()]

MARKER = {
    "kind": "multiple_choice",
    "choice_fields": [f"choice_{index}" for index in range(1, 9)],
    "correct_field": "correct",
}


def _migration():
    path = API_ROOT / "migrations" / "versions" / "0019_mc_template_tokens.py"
    spec = importlib.util.spec_from_file_location("migration_0019", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _schema() -> sa.Table:
    metadata = sa.MetaData()
    return sa.Table(
        "card_templates",
        metadata,
        sa.Column("template_id", sa.Uuid(), primary_key=True),
        sa.Column("note_type_id", sa.Uuid(), nullable=False),
        sa.Column("render", sa.JSON(), nullable=False),
    )


def test_updates_untouched_defaults_and_leaves_custom_templates_alone() -> None:
    engine = sa.create_engine("sqlite://")
    templates = _schema()
    templates.create(engine)
    module = _migration()

    with engine.begin() as connection:
        connection.execute(
            templates.insert(),
            [
                {
                    "template_id": TEMPLATE_IDS[0],
                    "note_type_id": MC_ID,
                    "render": {**MARKER, "question": "{{front}}"},
                },
                {
                    "template_id": TEMPLATE_IDS[1],
                    "note_type_id": COPY_ID,
                    "render": {**MARKER, "question": "{{front}}", "answer": ""},
                },
                {
                    "template_id": TEMPLATE_IDS[2],
                    "note_type_id": CUSTOMIZED_ID,
                    "render": {**MARKER, "question": "Custom {{front}}", "answer": ""},
                },
                {
                    "template_id": TEMPLATE_IDS[3],
                    "note_type_id": LEGACY_ID,
                    "render": {"kind": "multiple_choice", "question": "{{front}}"},
                },
            ],
        )

        module._upgrade_templates(connection)

        renders = {
            row["note_type_id"]: row["render"]
            for row in connection.execute(sa.select(templates)).mappings()
        }
        assert renders[MC_ID]["question"] == "{{front}}\n{{choices}}"
        assert (
            renders[MC_ID]["answer"]
            == "{{front}}\n{{choices}}\n{{correct_answers}}"
        )
        assert renders[COPY_ID]["question"] == "{{front}}\n{{choices}}"
        assert renders[CUSTOMIZED_ID]["question"] == "Custom {{front}}"
        assert renders[CUSTOMIZED_ID]["answer"] == ""
        assert "choices" not in renders[LEGACY_ID]["question"]
        assert renders[MC_ID]["choice_fields"] == MARKER["choice_fields"]
        assert renders[MC_ID]["correct_field"] == "correct"

        module._downgrade_templates(connection)

        reverted = {
            row["note_type_id"]: row["render"]
            for row in connection.execute(sa.select(templates)).mappings()
        }
        assert reverted[MC_ID]["question"] == "{{front}}"
        assert "answer" not in reverted[MC_ID]
        assert reverted[COPY_ID]["question"] == "{{front}}"
        assert "answer" not in reverted[COPY_ID]
        assert reverted[CUSTOMIZED_ID]["question"] == "Custom {{front}}"
