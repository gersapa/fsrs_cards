"""Make the answer field optional on the basic note types.

The question alone is enough to capture a note; the answer can be filled in
later. Applies to every write path because validation follows the built-in
note type's field flags.

Revision ID: 0026_optional_basic_back
Revises: 0025_automation_tokens
Create Date: 2026-11-05
"""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

import sqlalchemy as sa
from alembic import op

revision: str = "0026_optional_basic_back"
down_revision: str | None = "0025_automation_tokens"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 26

BASIC_NOTE_TYPE_IDS = (
    UUID("00000000-0000-4000-8000-000000000001"),
    UUID("00000000-0000-4000-8000-000000000002"),
    UUID("00000000-0000-4000-8000-000000000005"),
    UUID("00000000-0000-4000-8000-000000000006"),
)


def _set_back_required(required: bool) -> None:
    fields = sa.table(
        "note_type_fields",
        sa.column("note_type_id", sa.Uuid()),
        sa.column("name", sa.String()),
        sa.column("required", sa.Boolean()),
    )
    op.execute(
        fields.update()
        .where(
            sa.and_(
                fields.c.note_type_id.in_(BASIC_NOTE_TYPE_IDS),
                fields.c.name == "back",
            )
        )
        .values(required=required)
    )


def upgrade() -> None:
    _set_back_required(False)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    _set_back_required(True)
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=25
        )
    )
