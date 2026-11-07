"""Per-user card-retention choices for the review card options.

Revision ID: 0013_retention_options
Revises: 0012_card_actions
Create Date: 2026-11-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013_retention_options"
down_revision: str | None = "0012_card_actions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 13


def upgrade() -> None:
    op.create_table(
        "retention_options",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("retention", sa.Float(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_retention_options_user_id_users",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "position"),
        sa.CheckConstraint(
            "retention >= 0.80 AND retention <= 0.97",
            name="ck_retention_options_retention",
        ),
        sa.CheckConstraint(
            "position >= 1 AND position <= 5",
            name="ck_retention_options_position",
        ),
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("retention_options")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 12"))
