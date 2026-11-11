"""Tiered automatic backup retention.

Revision ID: 0041_backup_retention_tiers
Revises: 0040_backup_settings
Create Date: 2026-11-11
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0041_backup_retention_tiers"
down_revision: str | None = "0040_backup_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 39
PREVIOUS_SCHEMA_VERSION = 38


def upgrade() -> None:
    with op.batch_alter_table("backup_settings") as batch:
        batch.add_column(
            sa.Column(
                "auto_interval_minutes",
                sa.Integer(),
                nullable=False,
                server_default="30",
            )
        )
        batch.add_column(
            sa.Column(
                "recent_count",
                sa.Integer(),
                nullable=False,
                server_default="10",
            )
        )
        batch.add_column(
            sa.Column(
                "daily_count",
                sa.Integer(),
                nullable=False,
                server_default="7",
            )
        )
        batch.add_column(
            sa.Column(
                "weekly_count",
                sa.Integer(),
                nullable=False,
                server_default="4",
            )
        )
        batch.add_column(
            sa.Column(
                "monthly_count",
                sa.Integer(),
                nullable=False,
                server_default="6",
            )
        )
    op.execute(
        sa.text(
            "UPDATE backup_settings SET recent_count = "
            "CASE WHEN daily_retention < 1 THEN 1 "
            "WHEN daily_retention > 100 THEN 100 ELSE daily_retention END"
        )
    )
    with op.batch_alter_table("backup_settings") as batch:
        batch.drop_column("daily_retention")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    with op.batch_alter_table("backup_settings") as batch:
        batch.add_column(
            sa.Column(
                "daily_retention",
                sa.Integer(),
                nullable=False,
                server_default="10",
            )
        )
    op.execute(
        sa.text(
            "UPDATE backup_settings SET daily_retention = "
            "CASE WHEN recent_count < 1 THEN 1 "
            "WHEN recent_count > 100 THEN 100 ELSE recent_count END"
        )
    )
    with op.batch_alter_table("backup_settings") as batch:
        batch.drop_column("auto_interval_minutes")
        batch.drop_column("recent_count")
        batch.drop_column("daily_count")
        batch.drop_column("weekly_count")
        batch.drop_column("monthly_count")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=PREVIOUS_SCHEMA_VERSION
        )
    )
