"""Promote the current note types to the shared built-in formats.

Revision ID: 0058_promote_builtin_note_types
Revises: 0057_importance_tiers
Create Date: 2026-11-26
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.modules.content.note_types import (
    BASIC_NOTE_TYPE_ID,
    BASIC_REVERSED_NOTE_TYPE_ID,
    BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID,
    BASIC_USER_AI_NOTE_TYPE_ID,
    BUILTIN_NOTE_TYPES,
    MULTIPLE_CHOICE_NOTE_TYPE_ID,
    NOTE_TYPE_SCHEMA_VERSION,
    UWORLD_QBANK_NOTE_TYPE_ID,
    UWORLD_TESTS_NOTE_TYPE_ID,
)

revision: str = "0058_promote_builtin_note_types"
down_revision: str | None = "0057_importance_tiers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 56
PREVIOUS_SCHEMA_VERSION = 55

TARGET_IDS = (
    BASIC_NOTE_TYPE_ID,
    BASIC_REVERSED_NOTE_TYPE_ID,
    BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID,
    MULTIPLE_CHOICE_NOTE_TYPE_ID,
    UWORLD_QBANK_NOTE_TYPE_ID,
    BASIC_USER_AI_NOTE_TYPE_ID,
    UWORLD_TESTS_NOTE_TYPE_ID,
)
NEW_IDS = (BASIC_USER_AI_NOTE_TYPE_ID, UWORLD_TESTS_NOTE_TYPE_ID)
RESTORED_METADATA_IDS = (
    BASIC_NOTE_TYPE_ID,
    BASIC_REVERSED_NOTE_TYPE_ID,
    BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID,
    MULTIPLE_CHOICE_NOTE_TYPE_ID,
    UWORLD_QBANK_NOTE_TYPE_ID,
)
BUILTINS_BY_ID = {note_type.id: note_type for note_type in BUILTIN_NOTE_TYPES}


def _tables() -> dict[str, Any]:
    return {
        "note_types": sa.table(
            "note_types",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("key", sa.String()),
            sa.column("name", sa.String()),
            sa.column("schema_version", sa.Integer()),
            sa.column("created_at", sa.DateTime(timezone=True)),
            sa.column("updated_at", sa.DateTime(timezone=True)),
            sa.column("user_id", sa.Uuid()),
            sa.column("latex_header", sa.Text()),
            sa.column("latex_footer", sa.Text()),
            sa.column("latex_svg", sa.Boolean()),
            sa.column("sort_field_ordinal", sa.Integer()),
            sa.column("allows_multiple_correct", sa.Boolean()),
            sa.column("quick_add", sa.Boolean()),
        ),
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
            sa.column("key", sa.String()),
            sa.column("name", sa.String()),
            sa.column("ordinal", sa.Integer()),
            sa.column("render", sa.JSON()),
        ),
    }


def _field_values(field: Any) -> dict[str, Any]:
    return {
        "name": field.name,
        "field_type": field.field_type,
        "required": field.required,
        "description": field.description,
        "font_name": field.font_name,
        "font_size": field.font_size,
        "html_editor": field.html_editor,
        "rtl": field.rtl,
        "collapsed": field.collapsed,
        "exclude_from_search": field.exclude_from_search,
    }


def _sync_note_types(bind: sa.Connection, now: datetime) -> None:
    tables = _tables()
    note_types = tables["note_types"]
    for note_type_id in TARGET_IDS:
        builtin = BUILTINS_BY_ID[note_type_id]
        existing = bind.execute(
            sa.select(note_types).where(
                note_types.c.note_type_id == note_type_id
            )
        ).mappings().first()
        if existing is None:
            if note_type_id not in NEW_IDS:
                continue
            bind.execute(
                note_types.insert().values(
                    note_type_id=builtin.id,
                    key=builtin.key,
                    name=builtin.name,
                    schema_version=NOTE_TYPE_SCHEMA_VERSION,
                    created_at=now,
                    updated_at=now,
                    user_id=None,
                    latex_header=builtin.latex_header,
                    latex_footer=builtin.latex_footer,
                    latex_svg=builtin.latex_svg,
                    sort_field_ordinal=builtin.sort_field_ordinal,
                    allows_multiple_correct=builtin.allows_multiple_correct,
                    quick_add=builtin.quick_add,
                )
            )
            continue
        # Only the shared row is touched; a materialized user copy has its own
        # id and never matches these fixed built-in ids.
        if existing["user_id"] is not None:
            continue
        bind.execute(
            note_types.update()
            .where(note_types.c.note_type_id == note_type_id)
            .values(
                name=builtin.name,
                schema_version=NOTE_TYPE_SCHEMA_VERSION,
                updated_at=now,
                latex_header=builtin.latex_header,
                latex_footer=builtin.latex_footer,
                latex_svg=builtin.latex_svg,
                sort_field_ordinal=builtin.sort_field_ordinal,
                allows_multiple_correct=builtin.allows_multiple_correct,
                quick_add=builtin.quick_add,
            )
        )


def _sync_fields(bind: sa.Connection) -> None:
    tables = _tables()
    fields = tables["fields"]
    for note_type_id in TARGET_IDS:
        builtin = BUILTINS_BY_ID[note_type_id]
        existing = {
            row["name"]: row
            for row in bind.execute(
                sa.select(fields).where(
                    fields.c.note_type_id == note_type_id
                )
            ).mappings()
        }
        for ordinal, field in enumerate(builtin.fields):
            values = _field_values(field)
            current = existing.get(field.name)
            if current is None:
                bind.execute(
                    fields.insert().values(
                        note_type_id=note_type_id,
                        ordinal=ordinal,
                        **values,
                    )
                )
            else:
                bind.execute(
                    fields.update()
                    .where(
                        fields.c.note_type_id == note_type_id,
                        fields.c.name == field.name,
                    )
                    .values(ordinal=ordinal, **values)
                )


def _sync_templates(bind: sa.Connection) -> None:
    tables = _tables()
    templates = tables["templates"]
    for note_type_id in TARGET_IDS:
        builtin = BUILTINS_BY_ID[note_type_id]
        existing = {
            row["template_id"]: row
            for row in bind.execute(
                sa.select(templates).where(
                    templates.c.note_type_id == note_type_id
                )
            ).mappings()
        }
        for template in builtin.templates:
            values = {
                "key": template.key,
                "name": template.name,
                "ordinal": template.ordinal,
                "render": template.render,
            }
            if template.id in existing:
                bind.execute(
                    templates.update()
                    .where(templates.c.template_id == template.id)
                    .values(**values)
                )
            else:
                bind.execute(
                    templates.insert().values(
                        template_id=template.id,
                        note_type_id=note_type_id,
                        **values,
                    )
                )


def upgrade() -> None:
    bind = op.get_bind()
    now = datetime.now(UTC)
    _sync_note_types(bind, now)
    _sync_fields(bind)
    _sync_templates(bind)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def _restore_previous(bind: sa.Connection) -> None:
    tables = _tables()
    note_types = tables["note_types"]
    fields = tables["fields"]
    templates = tables["templates"]
    notes = sa.table("notes", sa.column("note_type_id", sa.Uuid()))
    if "notes" in sa.inspect(bind).get_table_names():
        referenced = bind.execute(
            sa.select(sa.func.count())
            .select_from(notes)
            .where(notes.c.note_type_id.in_(NEW_IDS))
        ).scalar_one()
        if referenced:
            raise RuntimeError(
                "cannot downgrade: notes still reference the promoted built-in "
                "note types; move those notes to another type first."
            )

    # Remove the promoted custom-only built-ins again.
    for note_type_id in NEW_IDS:
        bind.execute(
            templates.delete().where(
                templates.c.note_type_id == note_type_id
            )
        )
        bind.execute(
            fields.delete().where(fields.c.note_type_id == note_type_id)
        )
        bind.execute(
            note_types.delete().where(
                note_types.c.note_type_id == note_type_id,
                note_types.c.user_id.is_(None),
            )
        )

    # Restore the previous shared built-in fields and metadata.
    bind.execute(
        fields.delete().where(
            fields.c.note_type_id == BASIC_NOTE_TYPE_ID,
            fields.c.name == "source",
        )
    )
    for note_type_id in RESTORED_METADATA_IDS:
        bind.execute(
            fields.update()
            .where(fields.c.note_type_id == note_type_id)
            .values(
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
        note_types.update()
        .where(note_types.c.note_type_id == BASIC_REVERSED_NOTE_TYPE_ID)
        .values(name="Basic (and reversed card)")
    )


def downgrade() -> None:
    _restore_previous(op.get_bind())
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=PREVIOUS_SCHEMA_VERSION
        )
    )
