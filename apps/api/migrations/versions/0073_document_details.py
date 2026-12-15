"""Document metadata fields and tags.

Revision ID: 0073_document_details
Revises: 0072_documents
Create Date: 2026-12-14

Adds optional context, Markdown summary, and source to documents, plus the
document-owned ``document_tags`` table (ADR 0260). ``body`` keeps its name.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0073_document_details"
down_revision: str | None = "0072_documents"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 70
PREVIOUS_SCHEMA_VERSION = 69


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    for column in ("context", "summary", "source"):
        op.add_column(
            "documents",
            sa.Column(
                column,
                sa.Text(),
                nullable=False,
                server_default=sa.text("''"),
            ),
        )
    op.create_table(
        "document_tags",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "document_id",
            sa.Uuid(),
            sa.ForeignKey("documents.document_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("tag", sa.String(length=512), nullable=False),
        sa.PrimaryKeyConstraint(
            "document_id",
            "tag",
            name="pk_document_tags",
        ),
    )
    op.create_index(
        "ix_document_tags_user_id_tag",
        "document_tags",
        ["user_id", "tag"],
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(
        "ix_document_tags_user_id_tag",
        table_name="document_tags",
    )
    op.drop_table("document_tags")
    for column in ("source", "summary", "context"):
        op.drop_column("documents", column)
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
