"""Store per-user Revision Simulator defaults.

Revision ID: 0066_revision_simulator_defaults
Revises: 0065_retire_exam_planner
Create Date: 2026-12-01

The Simulator keeps one saved scenario per user and data source. The payload is
the normalized simulation request; the profile row is re-masked against the
live profile on read. Jobs and results remain in memory.

The downgrade drops the preference table and restores schema version 63.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0066_revision_simulator_defaults"
down_revision: str | None = "0065_retire_exam_planner"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 64
PREVIOUS_SCHEMA_VERSION = 63


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.create_table(
        "revision_simulator_defaults",
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.user_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("source", sa.String(16), primary_key=True),
        sa.Column(
            "config_schema_version",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
        sa.Column("config", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "source IN ('profile', 'synthetic')",
            name="ck_revision_simulator_defaults_source",
        ),
        sa.CheckConstraint(
            "config_schema_version >= 1",
            name="ck_revision_simulator_defaults_config_schema_version",
        ),
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_table("revision_simulator_defaults")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
