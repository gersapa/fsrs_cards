"""Record FSRS parameter optimizations per preset.

Revision ID: 0009_preset_optimization
Revises: 0008_identity
Create Date: 2026-11-01
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009_preset_optimization"
down_revision: str | None = "0008_identity"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 9


def upgrade() -> None:
    op.create_table(
        "preset_optimizations",
        sa.Column("optimization_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("preset_id", sa.Uuid(), nullable=False),
        sa.Column("preset_version_before", sa.Integer(), nullable=False),
        sa.Column("preset_version_after", sa.Integer(), nullable=False),
        sa.Column("review_count", sa.Integer(), nullable=False),
        sa.Column("card_count", sa.Integer(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=False),
        sa.Column("parameters", sa.JSON(), nullable=False),
        sa.Column("previous_parameters", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_preset_optimizations_user_id_users",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "preset_id"],
            ["presets.user_id", "presets.preset_id"],
            name="fk_preset_optimizations_user_id_preset_id_presets",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("optimization_id"),
        sa.UniqueConstraint(
            "user_id",
            "optimization_id",
            name="uq_preset_optimizations_user_id_optimization_id",
        ),
        sa.CheckConstraint(
            "review_count >= 0 AND card_count >= 0 AND duration_ms >= 0",
            name="ck_preset_optimizations_counts",
        ),
        sa.CheckConstraint(
            "preset_version_before >= 0 AND preset_version_after >= 0",
            name="ck_preset_optimizations_versions",
        ),
    )
    op.create_index(
        "ix_preset_optimizations_user_id_preset_id_created_at",
        "preset_optimizations",
        ["user_id", "preset_id", "created_at"],
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_index(
        "ix_preset_optimizations_user_id_preset_id_created_at",
        table_name="preset_optimizations",
    )
    op.drop_table("preset_optimizations")
    op.execute(sa.text("UPDATE library_meta SET schema_version = 8"))
