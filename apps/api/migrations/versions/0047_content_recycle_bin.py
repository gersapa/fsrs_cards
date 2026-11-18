"""Content recycle bin: record the deletion reason and restore batch.

Revision ID: 0047_content_recycle_bin
Revises: 0046_review_log_id_blob
Create Date: 2026-11-18
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision: str = "0047_content_recycle_bin"
down_revision: str | None = "0046_review_log_id_blob"
branch_labels: str | None = None
depends_on: str | None = None

SCHEMA_VERSION = 45
PREVIOUS_SCHEMA_VERSION = 44


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    for table in ("notes", "card_definitions"):
        op.add_column(
            table,
            sa.Column("deleted_reason", sa.String(length=16), nullable=True),
        )
        op.add_column(
            table,
            sa.Column("deletion_batch_id", sa.Uuid(), nullable=True),
        )
        op.create_index(
            f"ix_{table}_user_id_deleted_at",
            table,
            ["user_id", "deleted_at"],
        )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    for table in ("card_definitions", "notes"):
        op.drop_index(f"ix_{table}_user_id_deleted_at", table_name=table)
        op.drop_column(table, "deletion_batch_id")
        op.drop_column(table, "deleted_reason")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
