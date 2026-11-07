"""Session soft deletion for the session-history recycle bin.

Revision ID: 0030_session_soft_delete
Revises: 0029_quick_add_note_types
Create Date: 2026-11-05
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0030_session_soft_delete"
down_revision: str | None = "0029_quick_add_note_types"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 30


def upgrade() -> None:
    op.add_column(
        "review_sessions",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_review_sessions_user_id_deleted_at",
        "review_sessions",
        ["user_id", "deleted_at"],
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_index(
        "ix_review_sessions_user_id_deleted_at",
        table_name="review_sessions",
    )
    op.drop_column("review_sessions", "deleted_at")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 29"))
