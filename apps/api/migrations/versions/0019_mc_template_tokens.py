"""Template-driven Multiple Choice virtual tokens.

Revision ID: 0019_mc_template_tokens
Revises: 0018_field_multiple_choice
Create Date: 2026-11-03
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0019_mc_template_tokens"
down_revision: str | None = "0018_field_multiple_choice"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 19

MULTIPLE_CHOICE_ID = UUID("00000000-0000-4000-8000-000000000004")
OLD_QUESTION = "{{front}}"
NEW_QUESTION = "{{front}}\n{{choices}}"
NEW_ANSWER = "{{front}}\n{{choices}}\n{{correct_answers}}"


def _tables() -> dict[str, Any]:
    return {
        "note_types": sa.table(
            "note_types",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("user_id", sa.Uuid()),
        ),
        "templates": sa.table(
            "card_templates",
            sa.column("template_id", sa.Uuid()),
            sa.column("note_type_id", sa.Uuid()),
            sa.column("render", sa.JSON()),
        ),
    }


def _is_field_based_mc(render: dict[str, Any]) -> bool:
    choice_fields = render.get("choice_fields")
    correct_field = render.get("correct_field")
    return (
        render.get("kind") == "multiple_choice"
        and isinstance(choice_fields, list)
        and len(choice_fields) > 0
        and isinstance(correct_field, str)
        and bool(correct_field)
    )


def _upgrade_templates(bind: sa.Connection) -> None:
    templates = _tables()["templates"]
    for row in bind.execute(sa.select(templates)).mappings():
        render = dict(row["render"] or {})
        if not _is_field_based_mc(render):
            continue
        question = render.get("question")
        answer = render.get("answer", "")
        shared = row["note_type_id"] == MULTIPLE_CHOICE_ID
        untouched = question == OLD_QUESTION and answer in (None, "")
        if not shared and not untouched:
            continue
        render["question"] = NEW_QUESTION
        render["answer"] = NEW_ANSWER
        bind.execute(
            sa.update(templates)
            .where(templates.c.template_id == row["template_id"])
            .values(render=render)
        )


def _downgrade_templates(bind: sa.Connection) -> None:
    templates = _tables()["templates"]
    for row in bind.execute(sa.select(templates)).mappings():
        render = dict(row["render"] or {})
        if not _is_field_based_mc(render):
            continue
        if render.get("question") != NEW_QUESTION or render.get("answer") != NEW_ANSWER:
            continue
        render["question"] = OLD_QUESTION
        render.pop("answer", None)
        bind.execute(
            sa.update(templates)
            .where(templates.c.template_id == row["template_id"])
            .values(render=render)
        )


def upgrade() -> None:
    bind = op.get_bind()
    _upgrade_templates(bind)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    _downgrade_templates(bind)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=18
        )
    )
