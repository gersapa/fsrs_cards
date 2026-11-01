"""Baseline library metadata and local users.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-10-31
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision: str = "0001_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "library_meta",
        sa.Column("library_id", sa.Uuid(), primary_key=True),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("app_version", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "users",
        sa.Column("user_id", sa.Uuid(), primary_key=True),
        sa.Column("display_name", sa.String(length=200), nullable=False),
        sa.Column("is_local", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    meta_table = sa.table(
        "library_meta",
        sa.column("library_id", sa.Uuid()),
        sa.column("schema_version", sa.Integer()),
        sa.column("app_version", sa.String()),
        sa.column("created_at", sa.DateTime(timezone=True)),
    )
    now = datetime.now(UTC)
    op.bulk_insert(
        meta_table,
        [
            {
                "library_id": uuid4(),
                "schema_version": 1,
                "app_version": "0.1.0",
                "created_at": now,
            }
        ],
    )


def downgrade() -> None:
    op.drop_table("users")
    op.drop_table("library_meta")
