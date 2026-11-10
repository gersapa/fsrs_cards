"""Seed the built-in Image Occlusion note type.

Image Occlusion is the last Anki stock note type. The note stores an image
media reference and a small mask document; each group of shapes becomes one
card. A fresh database gets the current shape from migration 0003, which
imports ``BUILTIN_NOTE_TYPES``; this data-only revision adds it to existing
libraries and bumps the schema to 37.

Revision ID: 0039_image_occlusion
Revises: 0038_cloze_back_extra
Create Date: 2026-11-09
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa
from alembic import op

from fsrs_cards_api.modules.content.note_types import (
    IMAGE_OCCLUSION_NOTE_TYPE_ID,
    NOTE_TYPE_SCHEMA_VERSION,
    note_type_by_key,
)

revision: str = "0039_image_occlusion"
down_revision: str | None = "0038_cloze_back_extra"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 37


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


def _seed() -> None:
    note_type = note_type_by_key("image_occlusion")
    if note_type is None:
        raise RuntimeError("the Image Occlusion built-in definition is missing")
    existing = op.get_bind().execute(
        sa.text("SELECT 1 FROM note_types WHERE note_type_id = :id").bindparams(
            sa.bindparam("id", value=note_type.id, type_=sa.Uuid(as_uuid=True))
        )
    ).first()
    if existing is not None:
        # A fresh database seeded the row from migration 0003 before the sort
        # column existed, so make the sort field explicit here.
        op.execute(
            sa.text(
                "UPDATE note_types SET sort_field_ordinal = :ordinal "
                "WHERE note_type_id = :id"
            ).bindparams(
                sa.bindparam("ordinal", value=note_type.sort_field_ordinal),
                sa.bindparam(
                    "id", value=note_type.id, type_=sa.Uuid(as_uuid=True)
                ),
            )
        )
        return
    now = datetime.now(UTC)
    tables = _tables()
    op.bulk_insert(
        tables["note_types"],
        [
            {
                "note_type_id": note_type.id,
                "user_id": None,
                "key": note_type.key,
                "name": note_type.name,
                "schema_version": NOTE_TYPE_SCHEMA_VERSION,
                "latex_header": note_type.latex_header,
                "latex_footer": note_type.latex_footer,
                "latex_svg": note_type.latex_svg,
                "sort_field_ordinal": note_type.sort_field_ordinal,
                "allows_multiple_correct": False,
                "quick_add": note_type.quick_add,
                "created_at": now,
                "updated_at": now,
            }
        ],
    )
    op.bulk_insert(
        tables["fields"],
        [
            {
                "note_type_id": note_type.id,
                "ordinal": ordinal,
                "name": field.name,
                "field_type": field.field_type,
                "required": field.required,
                "description": None,
                "font_name": None,
                "font_size": None,
                "html_editor": False,
                "rtl": False,
                "collapsed": False,
                "exclude_from_search": field.name == "occlusion",
            }
            for ordinal, field in enumerate(note_type.fields)
        ],
    )
    op.bulk_insert(
        tables["templates"],
        [
            {
                "template_id": template.id,
                "note_type_id": note_type.id,
                "key": template.key,
                "name": template.name,
                "ordinal": template.ordinal,
                "render": template.render,
            }
            for template in note_type.templates
        ],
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
    type_id = sa.bindparam(
        "id", value=IMAGE_OCCLUSION_NOTE_TYPE_ID, type_=sa.Uuid(as_uuid=True)
    )
    # Downgrade is destructive: notes authored with Image Occlusion and their
    # cards are removed before the note type itself (same policy as 0014).
    note_ids = [
        row[0]
        for row in bind.execute(
            sa.text("SELECT note_id FROM notes WHERE note_type_id = :id").bindparams(
                type_id
            )
        )
    ]
    for note_id in note_ids:
        card_ids = [
            row[0]
            for row in bind.execute(
                sa.text(
                    "SELECT fsrs_card_id FROM card_definitions WHERE note_id = :note_id"
                ).bindparams(note_id=note_id)
            )
        ]
        bind.execute(
            sa.text("DELETE FROM card_definitions WHERE note_id = :note_id").bindparams(
                note_id=note_id
            )
        )
        for card_id in card_ids:
            for table in (
                "review_logs",
                "card_suspensions",
                "card_flags",
                "card_burials",
                "card_priorities",
            ):
                bind.execute(
                    sa.text(f"DELETE FROM {table} WHERE card_id = :card_id").bindparams(
                        card_id=card_id
                    )
                )
            bind.execute(
                sa.text("DELETE FROM cards WHERE card_id = :card_id").bindparams(
                    card_id=card_id
                )
            )
        bind.execute(
            sa.text("DELETE FROM note_options WHERE note_id = :note_id").bindparams(
                note_id=note_id
            )
        )
        bind.execute(
            sa.text("DELETE FROM notes WHERE note_id = :note_id").bindparams(
                note_id=note_id
            )
        )
    bind.execute(
        sa.text("DELETE FROM note_type_user_prefs WHERE note_type_id = :id").bindparams(
            type_id
        )
    )
    bind.execute(
        sa.text("DELETE FROM card_templates WHERE note_type_id = :id").bindparams(
            type_id
        )
    )
    bind.execute(
        sa.text("DELETE FROM note_type_fields WHERE note_type_id = :id").bindparams(
            type_id
        )
    )
    bind.execute(
        sa.text("DELETE FROM note_types WHERE note_type_id = :id").bindparams(
            type_id
        )
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=36
        )
    )
