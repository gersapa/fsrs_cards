"""Anki's stock Cloze Back Extra field.

The built-in Cloze note type gains an optional ``back_extra`` field, and its
template renders that field below the revealed cloze text on the answer side.
User-owned copies of Cloze are left untouched: editing a built-in materializes
a copy (ADR 0032), and the closest precedent, migration 0022, changed only the
shared built-in.

Revision ID: 0038_cloze_back_extra
Revises: 0037_browser_settings
Create Date: 2026-11-09
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0038_cloze_back_extra"
down_revision: str | None = "0037_browser_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 36

CLOZE_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000003")
BACK_EXTRA_FIELD = "back_extra"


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


def _add_back_extra_field(bind: sa.Connection) -> None:
    fields = _tables()["fields"]
    rows = (
        bind.execute(
            sa.select(fields).where(fields.c.note_type_id == CLOZE_NOTE_TYPE_ID)
        )
        .mappings()
        .all()
    )
    if not rows:
        # A fresh database gets the current built-in shape from migration
        # 0003, which imports the live BUILTIN_NOTE_TYPES tuple.
        return
    if any(str(row["name"]) == BACK_EXTRA_FIELD for row in rows):
        return
    next_ordinal = max(int(row["ordinal"]) for row in rows) + 1
    bind.execute(
        sa.insert(fields).values(
            note_type_id=CLOZE_NOTE_TYPE_ID,
            ordinal=next_ordinal,
            name=BACK_EXTRA_FIELD,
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


def _set_extra_field(bind: sa.Connection) -> None:
    templates = _tables()["templates"]
    for row in (
        bind.execute(
            sa.select(templates).where(
                templates.c.note_type_id == CLOZE_NOTE_TYPE_ID
            )
        )
        .mappings()
        .all()
    ):
        render = dict(row["render"] or {})
        if render.get("kind") != "cloze":
            continue
        if isinstance(render.get("extra_field"), str) and render["extra_field"]:
            continue
        render["extra_field"] = BACK_EXTRA_FIELD
        bind.execute(
            sa.update(templates)
            .where(templates.c.template_id == row["template_id"])
            .values(render=render)
        )


def upgrade() -> None:
    bind = op.get_bind()
    _add_back_extra_field(bind)
    _set_extra_field(bind)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    tables = _tables()
    templates = tables["templates"]
    fields = tables["fields"]
    for row in (
        bind.execute(
            sa.select(templates).where(
                templates.c.note_type_id == CLOZE_NOTE_TYPE_ID
            )
        )
        .mappings()
        .all()
    ):
        render = dict(row["render"] or {})
        if render.get("kind") != "cloze":
            continue
        if render.get("extra_field") != BACK_EXTRA_FIELD:
            continue
        render.pop("extra_field")
        bind.execute(
            sa.update(templates)
            .where(templates.c.template_id == row["template_id"])
            .values(render=render)
        )
    # Stored Back Extra values stay in the note JSON: the field row is gone, so
    # they are ignored, and they reappear if the library is upgraded again.
    bind.execute(
        sa.delete(fields).where(
            fields.c.note_type_id == CLOZE_NOTE_TYPE_ID,
            fields.c.name == BACK_EXTRA_FIELD,
        )
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=35
        )
    )
