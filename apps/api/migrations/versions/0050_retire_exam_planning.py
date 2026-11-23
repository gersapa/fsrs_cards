"""Retire the exam_revision planning tables.

Revision ID: 0050_retire_exam_planning
Revises: 0049_uworld_qbank
Create Date: 2026-11-22
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0050_retire_exam_planning"
down_revision: str | None = "0049_uworld_qbank"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA_VERSION = 48
PREVIOUS_SCHEMA_VERSION = 47


def _set_schema_version(version: int) -> None:
    op.execute(
        sa.text("UPDATE library_meta SET schema_version = :version").bindparams(
            version=version
        )
    )


def upgrade() -> None:
    for table in (
        "revision_plan_adjustments",
        "revision_capacity_observations",
        "revision_planned_reviews",
        "revision_plan_days",
        "revision_plan_versions",
        "revision_plans",
    ):
        op.drop_table(table)
    _set_schema_version(SCHEMA_VERSION)


def downgrade() -> None:
    op.create_table(
        "revision_plans",
        sa.Column("plan_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("target_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("target_timezone", sa.String(length=64), nullable=False),
        sa.Column("target_label", sa.String(length=200), nullable=True),
        sa.Column("target_retention", sa.Float(), nullable=True),
        sa.Column("start_day", sa.Date(), nullable=False),
        sa.Column("available_days", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("request_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("stale_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("stale_reason", sa.String(length=64), nullable=True),
        sa.Column("stale_resolution", sa.String(length=16), nullable=True),
        sa.UniqueConstraint("user_id", "plan_id", name="uq_revision_plans_user_id_plan_id"),
        sa.CheckConstraint(
            "target_retention IS NULL OR (target_retention > 0 AND target_retention < 1)",
            name="ck_revision_plans_target_retention",
        ),
        sa.CheckConstraint("available_days >= 0", name="ck_revision_plans_available_days"),
        sa.CheckConstraint(
            "status IN ('active', 'archived')",
            name="ck_revision_plans_status",
        ),
        sa.CheckConstraint(
            "stale_resolution IS NULL OR stale_resolution IN ('continue', 'replan')",
            name="ck_revision_plans_stale_resolution",
        ),
    )
    op.create_index(
        "ix_revision_plans_user_id_created_at",
        "revision_plans",
        ["user_id", "created_at"],
    )

    op.create_table(
        "revision_plan_versions",
        sa.Column("version_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("plan_id", sa.Uuid(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("capacity_json", sa.JSON(), nullable=False),
        sa.Column("forecast_json", sa.JSON(), nullable=False),
        sa.Column("plan_json", sa.JSON(), nullable=False),
        sa.Column("result_json", sa.JSON(), nullable=True),
        sa.Column("diff_json", sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id", "plan_id"],
            ["revision_plans.user_id", "revision_plans.plan_id"],
            name="fk_revision_plan_versions_user_id_plan_id_revision_plans",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "user_id",
            "version_id",
            name="uq_revision_plan_versions_user_id_version_id",
        ),
        sa.UniqueConstraint(
            "plan_id",
            "version",
            name="uq_revision_plan_versions_plan_id_version",
        ),
        sa.CheckConstraint("version >= 1", name="ck_revision_plan_versions_version"),
    )
    op.create_index(
        "ix_revision_plan_versions_user_id_created_at",
        "revision_plan_versions",
        ["user_id", "created_at"],
    )

    op.create_table(
        "revision_plan_days",
        sa.Column("version_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("study_day", sa.Date(), nullable=False),
        sa.Column("estimated_minutes", sa.Float(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "version_id"],
            ["revision_plan_versions.user_id", "revision_plan_versions.version_id"],
            name="fk_revision_plan_days_user_id_version_id_versions",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("version_id", "study_day", name="pk_revision_plan_days"),
        sa.CheckConstraint(
            "estimated_minutes >= 0",
            name="ck_revision_plan_days_estimated_minutes",
        ),
    )

    op.create_table(
        "revision_planned_reviews",
        sa.Column("version_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("study_day", sa.Date(), nullable=False),
        sa.Column("reason", sa.String(length=32), nullable=False),
        sa.Column("predicted_recall_before", sa.Float(), nullable=False),
        sa.Column("predicted_recall_at_target", sa.Float(), nullable=False),
        sa.Column("stability_before", sa.Float(), nullable=False),
        sa.Column("priority_weight", sa.Float(), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "version_id"],
            ["revision_plan_versions.user_id", "revision_plan_versions.version_id"],
            name="fk_revision_planned_reviews_user_id_version_id_versions",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id", "card_id"],
            ["cards.user_id", "cards.card_id"],
            name="fk_revision_planned_reviews_user_id_card_id_cards",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint(
            "version_id",
            "card_id",
            "study_day",
            name="pk_revision_planned_reviews",
        ),
    )
    op.create_index(
        "ix_revision_planned_reviews_user_id_card_id",
        "revision_planned_reviews",
        ["user_id", "card_id"],
    )

    op.create_table(
        "revision_capacity_observations",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.user_id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("study_day", sa.Date(), primary_key=True),
        sa.Column("reviews_completed", sa.Integer(), nullable=False),
        sa.Column("minutes_used", sa.Float(), nullable=True),
        sa.Column("queue_had_work", sa.Boolean(), nullable=False),
        sa.Column("marked_unusual", sa.Boolean(), nullable=False),
        sa.Column("is_blackout", sa.Boolean(), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column("day_type", sa.String(length=16), nullable=False),
        sa.Column("seconds_per_review", sa.Float(), nullable=True),
        sa.CheckConstraint(
            "reviews_completed >= 0",
            name="ck_revision_capacity_observations_reviews_completed",
        ),
    )

    op.create_table(
        "revision_plan_adjustments",
        sa.Column("adjustment_id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("version_id", sa.Uuid(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=False),
        sa.Column("old_day", sa.Date(), nullable=True),
        sa.Column("new_day", sa.Date(), nullable=True),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("reason", sa.String(length=200), nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id", "version_id"],
            ["revision_plan_versions.user_id", "revision_plan_versions.version_id"],
            name="fk_revision_plan_adjustments_user_id_version_id_versions",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "kind IN ('added', 'removed', 'moved')",
            name="ck_revision_plan_adjustments_kind",
        ),
    )
    op.create_index(
        "ix_revision_plan_adjustments_version_id",
        "revision_plan_adjustments",
        ["version_id"],
    )

    _set_schema_version(PREVIOUS_SCHEMA_VERSION)
