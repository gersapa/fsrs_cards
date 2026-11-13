"""Long nested note tags: widen tag names for larger tag hierarchies.

Revision ID: 0044_long_note_tags
Revises: 0043_mc_twelve_choices
Create Date: 2026-11-13
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision: str = "0044_long_note_tags"
down_revision: str | None = "0043_mc_twelve_choices"
branch_labels: str | None = None
depends_on: str | None = None

SCHEMA_VERSION = 42
PREVIOUS_SCHEMA_VERSION = 41


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    with op.batch_alter_table("tags") as batch:
        batch.alter_column(
            "name",
            existing_type=sa.String(length=64),
            type_=sa.String(length=512),
            existing_nullable=False,
        )
        batch.alter_column(
            "name_fold",
            existing_type=sa.String(length=200),
            type_=sa.Text(),
            existing_nullable=False,
            server_default="",
        )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    # The old schema cannot represent long tags. Drop the tags it cannot keep
    # and their note links, then restore the old widths. This is lossy for
    # tags longer than 64 characters; the migration round-trip test uses none.
    op.execute(
        sa.text(
            "DELETE FROM note_tags WHERE tag_id IN ("
            "SELECT tag_id FROM tags WHERE length(name) > 64"
            ")"
        )
    )
    op.execute(sa.text("DELETE FROM tags WHERE length(name) > 64"))
    op.execute(
        sa.text("UPDATE tags SET name_fold = substr(name_fold, 1, 200)")
    )
    with op.batch_alter_table("tags") as batch:
        batch.alter_column(
            "name",
            existing_type=sa.String(length=512),
            type_=sa.String(length=64),
            existing_nullable=False,
        )
        batch.alter_column(
            "name_fold",
            existing_type=sa.Text(),
            type_=sa.String(length=200),
            existing_nullable=False,
            server_default="",
        )
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
