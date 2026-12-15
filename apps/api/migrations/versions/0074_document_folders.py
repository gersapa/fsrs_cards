"""Independent document folder tree.

Revision ID: 0074_document_folders
Revises: 0073_document_details
Create Date: 2026-12-14

Adds the user-scoped ``document_folders`` tree and a nullable
``documents.folder_id`` assignment (ADR 0261). Folders are separate from decks
and carry no scheduling state.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0074_document_folders"
down_revision: str | None = "0073_document_details"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 71
PREVIOUS_SCHEMA_VERSION = 70


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.create_table(
        "document_folders",
        sa.Column("folder_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("parent_id", sa.Uuid(), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "parent_id"],
            ["document_folders.user_id", "document_folders.folder_id"],
            name="fk_document_folders_user_id_parent_id_document_folders",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id",
            "folder_id",
            name="uq_document_folders_user_id_folder_id",
        ),
        sa.CheckConstraint(
            "position >= 0",
            name="ck_document_folders_position",
        ),
    )
    op.create_index(
        "ix_document_folders_user_id_parent_id",
        "document_folders",
        ["user_id", "parent_id"],
    )
    op.create_index(
        "ix_document_folders_user_id_updated_at",
        "document_folders",
        ["user_id", "updated_at"],
    )
    with op.batch_alter_table("documents") as batch:
        batch.add_column(sa.Column("folder_id", sa.Uuid(), nullable=True))
        batch.create_foreign_key(
            "fk_documents_folder_id_document_folders",
            "document_folders",
            ["folder_id"],
            ["folder_id"],
            ondelete="SET NULL",
        )
    op.create_index(
        "ix_documents_user_id_folder_id",
        "documents",
        ["user_id", "folder_id"],
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_index(
        "ix_documents_user_id_folder_id",
        table_name="documents",
    )
    with op.batch_alter_table("documents") as batch:
        batch.drop_constraint(
            "fk_documents_folder_id_document_folders",
            type_="foreignkey",
        )
        batch.drop_column("folder_id")
    op.drop_index(
        "ix_document_folders_user_id_updated_at",
        table_name="document_folders",
    )
    op.drop_index(
        "ix_document_folders_user_id_parent_id",
        table_name="document_folders",
    )
    op.drop_table("document_folders")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
