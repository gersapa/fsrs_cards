"""Multiple Choice explanation field and labelled answer line.

Revision ID: 0022_mc_explanation
Revises: 0021_note_content_hash
Create Date: 2026-11-04
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0022_mc_explanation"
down_revision: str | None = "0021_note_content_hash"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 22

MULTIPLE_CHOICE_ID = UUID("00000000-0000-4000-8000-000000000004")
EXPLANATION_NAME = "explanation"
OLD_ANSWER = "{{front}}\n{{choices}}\n{{correct_answers}}"
NEW_ANSWER = (
    "{{front}}\n{{choices}}\n"
    "Correct answer(s): {{correct_answers}}\n{{explanation}}"
)


def _tables() -> dict[str, Any]:
    return {
        "fields": sa.table(
            "note_type_fields",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("ordinal", sa.Integer()),
            sa.column("name", sa.String()),
            sa.column("field_type", sa.String()),
            sa.column("required", sa.Boolean()),
            sa.column("description", sa.Text()),
            sa.column("font_name", sa.String()),
            sa.column("font_size", sa.Integer()),
            sa.column("html_editor", sa.Boolean()),
            sa.column("rtl", sa.Boolean()),
            sa.column("collapsed", sa.Boolean()),
            sa.column("exclude_from_search", sa.Boolean()),
        ),
        "templates": sa.table(
            "card_templates",
            sa.column("template_id", sa.Uuid()),
            sa.column("note_type_id", sa.Uuid()),
            sa.column("render", sa.JSON()),
        ),
    }


def _add_explanation_field(bind: sa.Connection) -> None:
    fields = _tables()["fields"]
    rows = (
        bind.execute(
            sa.select(fields).where(
                fields.c.note_type_id == MULTIPLE_CHOICE_ID
            )
        )
        .mappings()
        .all()
    )
    if not rows:
        # A fresh database gets the current built-in shape from migration
        # 0003, which imports the live BUILTIN_NOTE_TYPES tuple.
        return
    if any(str(row["name"]) == EXPLANATION_NAME for row in rows):
        return
    next_ordinal = max(int(row["ordinal"]) for row in rows) + 1
    bind.execute(
        sa.insert(fields).values(
            note_type_id=MULTIPLE_CHOICE_ID,
            ordinal=next_ordinal,
            name=EXPLANATION_NAME,
            field_type="text",
            required=False,
            description=None,
            font_name=None,
            font_size=None,
            html_editor=False,
            rtl=False,
            collapsed=False,
            exclude_from_search=False,
        )
    )


def _update_builtin_template(bind: sa.Connection, *, answer: str) -> None:
    templates = _tables()["templates"]
    for row in (
        bind.execute(
            sa.select(templates).where(
                templates.c.note_type_id == MULTIPLE_CHOICE_ID
            )
        )
        .mappings()
        .all()
    ):
        render = dict(row["render"] or {})
        if render.get("kind") != "multiple_choice":
            continue
        render["answer"] = answer
        bind.execute(
            sa.update(templates)
            .where(templates.c.template_id == row["template_id"])
            .values(render=render)
        )


def upgrade() -> None:
    bind = op.get_bind()
    _add_explanation_field(bind)
    _update_builtin_template(bind, answer=NEW_ANSWER)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    templates = _tables()["templates"]
    fields = _tables()["fields"]
    for row in (
        bind.execute(
            sa.select(templates).where(
                templates.c.note_type_id == MULTIPLE_CHOICE_ID
            )
        )
        .mappings()
        .all()
    ):
        render = dict(row["render"] or {})
        if render.get("kind") != "multiple_choice":
            continue
        if render.get("answer") != NEW_ANSWER:
            continue
        render["answer"] = OLD_ANSWER
        bind.execute(
            sa.update(templates)
            .where(templates.c.template_id == row["template_id"])
            .values(render=render)
        )
    # Stored explanation values stay in the note JSON: the field row is gone,
    # so they are ignored, and they reappear if the library is upgraded again.
    bind.execute(
        sa.delete(fields).where(
            fields.c.note_type_id == MULTIPLE_CHOICE_ID,
            fields.c.name == EXPLANATION_NAME,
        )
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=21
        )
    )
