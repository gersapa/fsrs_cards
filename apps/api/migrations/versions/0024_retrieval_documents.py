"""Hosted retrieval vectors.

SQLite keeps its derived vectors in a sidecar file, so this migration creates
``retrieval_documents`` only on PostgreSQL. The schema version still advances
on every dialect so a library cannot be opened by an older application.

Revision ID: 0024_retrieval_documents
Revises: 0023_assistant_proposals
Create Date: 2026-11-04
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0024_retrieval_documents"
down_revision: str | None = "0023_assistant_proposals"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 24


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.create_table(
            "retrieval_documents",
            sa.Column("user_id", sa.Uuid(), nullable=False),
            sa.Column("note_id", sa.Uuid(), nullable=False),
            sa.Column("model_id", sa.String(length=64), nullable=False),
            sa.Column("content_hash", sa.String(length=64), nullable=False),
            sa.Column("vector", sa.LargeBinary(), nullable=False),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(
                ["user_id"],
                ["users.user_id"],
                name="fk_retrieval_documents_user_id_users",
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint(
                "user_id",
                "note_id",
                "model_id",
                name="pk_retrieval_documents",
            ),
        )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.drop_table("retrieval_documents")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=23
        )
    )
