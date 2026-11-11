"""Per-profile backup folder and retention preferences.

Revision ID: 0040_backup_settings
Revises: 0039_image_occlusion
Create Date: 2026-11-10
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0040_backup_settings"
down_revision: str | None = "0039_image_occlusion"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 38
PREVIOUS_SCHEMA_VERSION = 37


def upgrade() -> None:
    op.create_table(
        "backup_settings",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("directory", sa.Text(), nullable=True),
        sa.Column(
            "daily_retention",
            sa.Integer(),
            nullable=False,
            server_default="10",
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("backup_settings")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=PREVIOUS_SCHEMA_VERSION
        )
    )
