"""Quick Add note types for the Fast Add selector.

Adds the canonical and per-user flags behind the note-type option
"Include in quick note type selector". The shared Basic and Cloze built-ins
are marked by default; every other type starts unmarked.

Revision ID: 0029_quick_add_note_types
Revises: 0028_browser_cards
Create Date: 2026-11-05
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0029_quick_add_note_types"
down_revision: str | None = "0028_browser_cards"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 29

BASIC_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000001")
CLOZE_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000003")
QUICK_ADD_DEFAULT_IDS = (BASIC_NOTE_TYPE_ID, CLOZE_NOTE_TYPE_ID)


def upgrade() -> None:
    op.add_column(
        "note_types",
        sa.Column(
            "quick_add",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "note_type_user_prefs",
        sa.Column("quick_add", sa.Boolean(), nullable=True),
    )

    note_types = sa.table(
        "note_types",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("quick_add", sa.Boolean()),
    )
    op.execute(
        note_types.update()
        .where(note_types.c.note_type_id.in_(QUICK_ADD_DEFAULT_IDS))
        .values(quick_add=True)
    )

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_column("note_type_user_prefs", "quick_add")
    op.drop_column("note_types", "quick_add")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=28
        )
    )
