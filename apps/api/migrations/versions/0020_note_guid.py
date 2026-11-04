"""Stable note GUIDs for repeatable imports and future online updates.

Revision ID: 0020_note_guid
Revises: 0019_mc_template_tokens
Create Date: 2026-11-03
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision: str = "0020_note_guid"
down_revision: str | None = "0019_mc_template_tokens"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 20
GUID_INDEX = "uq_notes_user_id_guid"


def _notes_table() -> sa.Table:
    return sa.table(
        "notes",
        sa.column("note_id", sa.Uuid()),
        sa.column("guid", sa.String(64)),
    )


def upgrade() -> None:
    bind = op.get_bind()
    # A constant server default lets SQLite add a NOT NULL column in place; the
    # value is only a backfill placeholder and is replaced below for every row.
    op.add_column(
        "notes",
        sa.Column("guid", sa.String(64), nullable=False, server_default=""),
    )

    notes = _notes_table()
    for note_id in bind.execute(sa.select(notes.c.note_id)).scalars():
        bind.execute(
            sa.update(notes)
            .where(notes.c.note_id == note_id)
            .values(guid=uuid4().hex)
        )

    # A unique index avoids a SQLite table rebuild, which would have to drop a
    # table that note_options and card_definitions still reference.
    op.create_index(GUID_INDEX, "notes", ["user_id", "guid"], unique=True)

    if bind.dialect.name != "sqlite":
        op.alter_column("notes", "guid", server_default=None)

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_index(GUID_INDEX, table_name="notes")
    op.drop_column("notes", "guid")

    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=19
        )
    )
