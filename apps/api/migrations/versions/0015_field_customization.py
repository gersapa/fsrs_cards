"""Editable note-type fields: field metadata and the browser sort field.

Mirrors Anki's Field.Config (description, font, size, RTL, HTML editor, collapse,
exclude from search) plus the note type's sort-field ordinal. Field renames and
deletions also rewrite note JSON and templates at runtime; no data migration is
needed here.

Revision ID: 0015_field_customization
Revises: 0014_note_type_management
Create Date: 2026-11-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015_field_customization"
down_revision: str | None = "0014_note_type_management"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 15


def upgrade() -> None:
    op.add_column(
        "note_types",
        sa.Column(
            "sort_field_ordinal",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "note_type_fields",
        sa.Column("description", sa.Text(), nullable=True),
    )
    op.add_column(
        "note_type_fields",
        sa.Column("font_name", sa.String(length=100), nullable=True),
    )
    op.add_column(
        "note_type_fields",
        sa.Column("font_size", sa.Integer(), nullable=True),
    )
    op.add_column(
        "note_type_fields",
        sa.Column(
            "html_editor",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "note_type_fields",
        sa.Column(
            "rtl",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "note_type_fields",
        sa.Column(
            "collapsed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "note_type_fields",
        sa.Column(
            "exclude_from_search",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_column("note_type_fields", "exclude_from_search")
    op.drop_column("note_type_fields", "collapsed")
    op.drop_column("note_type_fields", "rtl")
    op.drop_column("note_type_fields", "html_editor")
    op.drop_column("note_type_fields", "font_size")
    op.drop_column("note_type_fields", "font_name")
    op.drop_column("note_type_fields", "description")
    op.drop_column("note_types", "sort_field_ordinal")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 14"))
