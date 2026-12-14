"""Standalone ad hoc documents.

Revision ID: 0072_documents
Revises: 0071_preset_reschedule_on_change
Create Date: 2026-12-14

Adds the user-scoped ``documents`` table for the ad hoc Documents panel
(ADR 0259). Documents are not notes and carry no scheduling state. Soft delete
moves a row to the content Recycle Bin, which restores or purges it.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0072_documents"
down_revision: str | None = "0071_preset_reschedule_on_change"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 69
PREVIOUS_SCHEMA_VERSION = 68


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.create_table(
        "documents",
        sa.Column("document_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "title",
            sa.String(length=200),
            nullable=False,
            server_default=sa.text("''"),
        ),
        sa.Column(
            "body",
            sa.Text(),
            nullable=False,
            server_default=sa.text("''"),
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "user_id",
            "document_id",
            name="uq_documents_user_id_document_id",
        ),
    )
    op.create_index(
        "ix_documents_user_id_deleted_at",
        "documents",
        ["user_id", "deleted_at"],
    )
    op.create_index(
        "ix_documents_user_id_updated_at",
        "documents",
        ["user_id", "updated_at"],
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(
        "ix_documents_user_id_updated_at",
        table_name="documents",
    )
    op.drop_index(
        "ix_documents_user_id_deleted_at",
        table_name="documents",
    )
    op.drop_table("documents")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
