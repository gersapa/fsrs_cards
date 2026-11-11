"""External backup reminder preferences and tracking state.

Revision ID: 0042_external_backup_reminders
Revises: 0041_backup_retention_tiers
Create Date: 2026-11-11
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0042_external_backup_reminders"
down_revision: str | None = "0041_backup_retention_tiers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 40
PREVIOUS_SCHEMA_VERSION = 39


def upgrade() -> None:
    with op.batch_alter_table("backup_settings") as batch:
        batch.add_column(
            sa.Column(
                "external_reminder_enabled",
                sa.Boolean(),
                nullable=False,
                server_default=sa.true(),
            )
        )
        batch.add_column(
            sa.Column(
                "external_reminder_amount",
                sa.Integer(),
                nullable=False,
                server_default="1",
            )
        )
        batch.add_column(
            sa.Column(
                "external_reminder_unit",
                sa.Text(),
                nullable=False,
                server_default="weeks",
            )
        )
        batch.add_column(
            sa.Column("external_default_directory", sa.Text(), nullable=True)
        )
        batch.add_column(
            sa.Column(
                "external_reminder_started_at",
                sa.DateTime(timezone=True),
                nullable=True,
            )
        )
        batch.add_column(
            sa.Column(
                "external_last_export_at",
                sa.DateTime(timezone=True),
                nullable=True,
            )
        )
        batch.add_column(
            sa.Column(
                "external_snoozed_until",
                sa.DateTime(timezone=True),
                nullable=True,
            )
        )

    op.execute(
        sa.text(
            "UPDATE backup_settings SET external_reminder_started_at = "
            "CURRENT_TIMESTAMP WHERE external_reminder_started_at IS NULL"
        )
    )
    op.execute(
        sa.text(
            "INSERT INTO backup_settings ("
            "user_id, updated_at, external_reminder_started_at"
            ") SELECT u.user_id, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP "
            "FROM users u WHERE NOT EXISTS ("
            "SELECT 1 FROM backup_settings b WHERE b.user_id = u.user_id"
            ")"
        )
    )
    with op.batch_alter_table("backup_settings") as batch:
        batch.alter_column(
            "external_reminder_started_at",
            existing_type=sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    with op.batch_alter_table("backup_settings") as batch:
        batch.drop_column("external_snoozed_until")
        batch.drop_column("external_last_export_at")
        batch.drop_column("external_reminder_started_at")
        batch.drop_column("external_default_directory")
        batch.drop_column("external_reminder_unit")
        batch.drop_column("external_reminder_amount")
        batch.drop_column("external_reminder_enabled")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=PREVIOUS_SCHEMA_VERSION
        )
    )
