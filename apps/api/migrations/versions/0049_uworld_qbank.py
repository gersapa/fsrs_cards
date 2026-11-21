"""Seed the built-in Uworld Qbank note type.

Existing libraries receive the 21-field Multiple Choice schema and the current
front/back/CSS layout. A fresh database already gets the definition from
migration 0003; this revision fills in the field flags and metadata there.
Bumps the schema to 47.

Revision ID: 0049_uworld_qbank
Revises: 0048_review_undo_snapshots
Create Date: 2026-11-20
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.modules.content.note_types import (
    NOTE_TYPE_SCHEMA_VERSION,
    UWORLD_QBANK_NOTE_TYPE_ID,
    BuiltinField,
    BuiltinNoteType,
    note_type_by_key,
)

revision: str = "0049_uworld_qbank"
down_revision: str | None = "0048_review_undo_snapshots"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 47
DEFAULT_FONT_NAME = "Segoe UI"
DEFAULT_FONT_SIZE = 13


def _tables() -> dict[str, sa.Table]:
    return {
        "note_types": sa.table(
            "note_types",
            sa.column("note_type_id", sa.Uuid()),
            sa.column("user_id", sa.Uuid()),
            sa.column("key", sa.String()),
            sa.column("name", sa.String()),
            sa.column("schema_version", sa.Integer()),
            sa.column("latex_header", sa.Text()),
            sa.column("latex_footer", sa.Text()),
            sa.column("latex_svg", sa.Boolean()),
            sa.column("sort_field_ordinal", sa.Integer()),
            sa.column("allows_multiple_correct", sa.Boolean()),
            sa.column("quick_add", sa.Boolean()),
            sa.column("created_at", sa.DateTime(timezone=True)),
            sa.column("updated_at", sa.DateTime(timezone=True)),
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


def _field_values(
    note_type_id: UUID, ordinal: int, field: BuiltinField
) -> dict[str, Any]:
    return {
        "note_type_id": note_type_id,
        "ordinal": ordinal,
        "name": field.name,
        "field_type": field.field_type,
        "required": field.required,
        "description": None,
        "font_name": DEFAULT_FONT_NAME,
        "font_size": DEFAULT_FONT_SIZE,
        "html_editor": False,
        "rtl": False,
        "collapsed": field.collapsed,
        "exclude_from_search": field.exclude_from_search,
    }


def _note_type_values(
    note_type: BuiltinNoteType, now: datetime
) -> dict[str, Any]:
    return {
        "note_type_id": note_type.id,
        "user_id": None,
        "key": note_type.key,
        "name": note_type.name,
        "schema_version": NOTE_TYPE_SCHEMA_VERSION,
        "latex_header": note_type.latex_header,
        "latex_footer": note_type.latex_footer,
        "latex_svg": note_type.latex_svg,
        "sort_field_ordinal": note_type.sort_field_ordinal,
        "allows_multiple_correct": note_type.allows_multiple_correct,
        "quick_add": note_type.quick_add,
        "created_at": now,
        "updated_at": now,
    }


def _seed() -> None:
    note_type = note_type_by_key("uworld_qbank")
    if note_type is None:
        raise RuntimeError("the Uworld Qbank built-in definition is missing")

    bind = op.get_bind()
    tables = _tables()
    now = datetime.now(UTC)
    type_id = note_type.id

    existing = bind.execute(
        sa.select(tables["note_types"].c.note_type_id).where(
            tables["note_types"].c.note_type_id == type_id
        )
    ).first()
    if existing is not None:
        # A fresh database seeded the row from migration 0003 before the
        # field flags and later note-type columns existed. Bring it current.
        bind.execute(
            tables["note_types"]
            .update()
            .where(tables["note_types"].c.note_type_id == type_id)
            .values(
                user_id=None,
                key=note_type.key,
                name=note_type.name,
                schema_version=NOTE_TYPE_SCHEMA_VERSION,
                latex_header=note_type.latex_header,
                latex_footer=note_type.latex_footer,
                latex_svg=note_type.latex_svg,
                sort_field_ordinal=note_type.sort_field_ordinal,
                allows_multiple_correct=note_type.allows_multiple_correct,
                quick_add=note_type.quick_add,
                updated_at=now,
            )
        )
        for ordinal, field in enumerate(note_type.fields):
            bind.execute(
                tables["fields"]
                .update()
                .where(
                    tables["fields"].c.note_type_id == type_id,
                    tables["fields"].c.ordinal == ordinal,
                )
                .values(**_field_values(type_id, ordinal, field))
            )
        for template in note_type.templates:
            bind.execute(
                tables["templates"]
                .update()
                .where(tables["templates"].c.template_id == template.id)
                .values(
                    key=template.key,
                    name=template.name,
                    ordinal=template.ordinal,
                    render=template.render,
                )
            )
        return

    conflict = bind.execute(
        sa.select(tables["note_types"].c.note_type_id).where(
            tables["note_types"].c.key == note_type.key
        )
    ).first()
    if conflict is not None:
        raise RuntimeError(
            f"note type key {note_type.key!r} is already in use; "
            "cannot seed the built-in Uworld Qbank"
        )

    op.bulk_insert(tables["note_types"], [_note_type_values(note_type, now)])
    op.bulk_insert(
        tables["fields"],
        [
            _field_values(type_id, ordinal, field)
            for ordinal, field in enumerate(note_type.fields)
        ],
    )
    op.bulk_insert(
        tables["templates"],
        [
            {
                "template_id": template.id,
                "note_type_id": type_id,
                "key": template.key,
                "name": template.name,
                "ordinal": template.ordinal,
                "render": template.render,
            }
            for template in note_type.templates
        ],
    )


def _delete_in(
    bind: sa.Connection,
    table: str,
    column: str,
    values: Sequence[Any],
) -> None:
    if not values:
        return
    placeholders = ", ".join(f":v{index}" for index in range(len(values)))
    bind.execute(
        sa.text(f"DELETE FROM {table} WHERE {column} IN ({placeholders})"),
        {f"v{index}": value for index, value in enumerate(values)},
    )


def _delete_notes_of_type(bind: sa.Connection, type_id: UUID) -> None:
    type_param = sa.bindparam(
        "type_id", value=type_id, type_=sa.Uuid(as_uuid=True)
    )
    note_ids = [
        row[0]
        for row in bind.execute(
            sa.text(
                "SELECT note_id FROM notes WHERE note_type_id = :type_id"
            ).bindparams(type_param)
        )
    ]
    for note_id in note_ids:
        note_param = sa.bindparam("note_id", value=note_id)
        card_ids = [
            row[0]
            for row in bind.execute(
                sa.text(
                    "SELECT fsrs_card_id FROM card_definitions "
                    "WHERE note_id = :note_id"
                ).bindparams(note_param)
            )
        ]
        if card_ids:
            card_params = {
                f"card{index}": value for index, value in enumerate(card_ids)
            }
            card_placeholders = ", ".join(
                f":card{index}" for index in range(len(card_ids))
            )
            presentation_ids = [
                row[0]
                for row in bind.execute(
                    sa.text(
                        "SELECT presentation_id FROM card_presentations "
                        f"WHERE card_id IN ({card_placeholders})"
                    ),
                    card_params,
                )
            ]
            _delete_in(
                bind,
                "card_presentation_options",
                "presentation_id",
                presentation_ids,
            )
            _delete_in(bind, "card_presentations", "card_id", card_ids)
            for table in (
                "review_session_items",
                "revision_planned_reviews",
                "group_members",
                "card_schedule_changes",
                "card_priorities",
                "review_logs",
                "card_burials",
                "card_flags",
                "card_suspensions",
            ):
                _delete_in(bind, table, "card_id", card_ids)
        bind.execute(
            sa.text(
                "DELETE FROM card_definitions WHERE note_id = :note_id"
            ).bindparams(note_param)
        )
        _delete_in(bind, "cards", "card_id", card_ids)
        for table in (
            "browser_cards",
            "note_search_fields",
            "note_tags",
            "note_options",
        ):
            bind.execute(
                sa.text(f"DELETE FROM {table} WHERE note_id = :note_id").bindparams(
                    note_param
                )
            )
        bind.execute(
            sa.text("DELETE FROM notes WHERE note_id = :note_id").bindparams(
                note_param
            )
        )


def upgrade() -> None:
    _seed()
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    _delete_notes_of_type(bind, UWORLD_QBANK_NOTE_TYPE_ID)
    type_param = sa.bindparam(
        "type_id", value=UWORLD_QBANK_NOTE_TYPE_ID, type_=sa.Uuid(as_uuid=True)
    )
    for table in (
        "note_type_user_prefs",
        "card_templates",
        "note_type_fields",
        "note_types",
    ):
        bind.execute(
            sa.text(f"DELETE FROM {table} WHERE note_type_id = :type_id").bindparams(
                type_param
            )
        )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=46
        )
    )
