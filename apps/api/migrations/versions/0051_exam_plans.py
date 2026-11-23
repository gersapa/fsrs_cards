"""App-owned, advisory exam plan snapshots.

Revision ID: 0051_exam_plans
Revises: 0050_retire_exam_planning
Create Date: 2026-11-23
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0051_exam_plans"
down_revision: str | None = "0050_retire_exam_planning"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 49
PREVIOUS_SCHEMA_VERSION = 48


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.create_table(
        "exam_plans",
        sa.Column("plan_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("exam_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("plan_start_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(length=64), nullable=False),
        sa.Column("optimizer", sa.String(length=32), nullable=False),
        sa.Column("daily_attempt_cap", sa.Integer(), nullable=True),
        sa.Column("request_json", sa.JSON(), nullable=False),
        sa.Column("result_json", sa.JSON(), nullable=False),
        sa.Column("snapshot_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("engine_id", sa.String(length=64), nullable=False),
        sa.Column("engine_version", sa.String(length=32), nullable=False),
        sa.Column("memory_model_id", sa.String(length=64), nullable=False),
        sa.Column("memory_model_version", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("superseded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("supersedes_plan_id", sa.Uuid(), nullable=True),
        sa.UniqueConstraint("user_id", "plan_id", name="uq_exam_plans_user_id_plan_id"),
        sa.CheckConstraint(
            "status IN ('feasible', 'infeasible', 'partial', 'unsupported', "
            "'stale', 'insufficient_data')",
            name="ck_exam_plans_status",
        ),
        sa.CheckConstraint(
            "daily_attempt_cap IS NULL OR daily_attempt_cap >= 0",
            name="ck_exam_plans_daily_attempt_cap",
        ),
    )
    op.create_index(
        "ix_exam_plans_user_id_created_at",
        "exam_plans",
        ["user_id", "created_at"],
    )
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.drop_table("exam_plans")
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
