"""Retire the Exam planner: drop plan tables and optimizer sessions.

Revision ID: 0065_retire_exam_planner
Revises: 0064_source_field_after_back
Create Date: 2026-11-29

The synthetic Revision Simulator replaces the real-library Exam planner. This
revision removes the planner's persisted state with no history: optimizer
session rows and their items are deleted, then ``exam_grade_models`` and
``exam_plans`` are dropped. Review logs and every non-optimizer session stay.

The widened ``review_sessions.mode`` / ``review_session_items.source_kind``
CHECK constraints from 0052 are deliberately left in place. Narrowing them
would rebuild both tables for a cosmetic change and could violate the
append-only review history.

The downgrade recreates the two tables empty and restores schema version 62;
plan rows and optimizer sessions are not restored.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0065_retire_exam_planner"
down_revision: str | None = "0064_source_field_after_back"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 63
PREVIOUS_SCHEMA_VERSION = 62


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    op.execute(
        sa.text(
            "DELETE FROM review_session_items "
            "WHERE source_kind = 'optimizer' "
            "OR session_id IN ("
            "SELECT session_id FROM review_sessions WHERE mode = 'optimizer'"
            ")"
        )
    )
    op.execute(sa.text("DELETE FROM review_sessions WHERE mode = 'optimizer'"))
    op.drop_table("exam_grade_models")
    op.drop_table("exam_plans")
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.create_table(
        "exam_plans",
        sa.Column("plan_id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("exam_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("plan_start_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("time_zone", sa.String(64), nullable=False),
        sa.Column("optimizer", sa.String(32), nullable=False),
        sa.Column("daily_attempt_cap", sa.Integer(), nullable=True),
        sa.Column("request_json", sa.JSON(), nullable=False),
        sa.Column("result_json", sa.JSON(), nullable=False),
        sa.Column("snapshot_fingerprint", sa.String(64), nullable=False),
        sa.Column("engine_id", sa.String(64), nullable=False),
        sa.Column("engine_version", sa.String(32), nullable=False),
        sa.Column("memory_model_id", sa.String(64), nullable=False),
        sa.Column("memory_model_version", sa.String(32), nullable=False),
        sa.Column("grade_model_id", sa.String(64), nullable=True),
        sa.Column("grade_model_version", sa.String(128), nullable=True),
        sa.Column("grade_model_source", sa.String(16), nullable=True),
        sa.Column("grade_model_artifact_hash", sa.String(64), nullable=True),
        sa.Column("grade_model_label", sa.String(64), nullable=True),
        sa.Column(
            "grade_model_personalized",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("superseded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("supersedes_plan_id", sa.Uuid(as_uuid=True), nullable=True),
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
    op.create_table(
        "exam_grade_models",
        sa.Column("artifact_id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("model_id", sa.String(64), nullable=False),
        sa.Column("model_version", sa.String(128), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("label", sa.String(64), nullable=False),
        sa.Column("artifact_hash", sa.String(64), nullable=False),
        sa.Column("personalized", sa.Boolean(), nullable=False),
        sa.Column("sufficient", sa.Boolean(), nullable=False),
        sa.Column("total_observations", sa.Integer(), nullable=False),
        sa.Column("test_observations", sa.Integer(), nullable=False),
        sa.Column("model_json", sa.JSON(), nullable=False),
        sa.Column("disclosure_json", sa.JSON(), nullable=False),
        sa.Column("export_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "user_id",
            "artifact_hash",
            name="uq_exam_grade_models_user_id_artifact_hash",
        ),
    )
    op.create_index(
        "ix_exam_grade_models_user_id_created_at",
        "exam_grade_models",
        ["user_id", "created_at"],
    )
    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
