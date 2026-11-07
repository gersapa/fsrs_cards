"""Per-user Browser panel settings.

Revision ID: 0037_browser_settings
Revises: 0036_card_schedule_changes
Create Date: 2026-11-06
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0037_browser_settings"
down_revision: str | None = "0036_card_schedule_changes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 35
PREVIOUS_SCHEMA_VERSION = 34


def upgrade() -> None:
    op.create_table(
        "browser_settings",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "editor_open", sa.Boolean(), nullable=False, server_default="0"
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=SCHEMA_VERSION
        )
    )


def downgrade() -> None:
    op.drop_table("browser_settings")
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=PREVIOUS_SCHEMA_VERSION
        )
    )
