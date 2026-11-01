"""Planning tables: plans, append-only versions, days, reviews, capacity."""

from __future__ import annotations

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    PrimaryKeyConstraint,
    String,
    Table,
    UniqueConstraint,
    Uuid,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards  # noqa: F401

revision_plans = Table(
    "revision_plans",
    metadata,
    Column("plan_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("target_at", UtcDateTime(), nullable=False),
    Column("target_timezone", String(64), nullable=False),
    Column("target_label", String(200), nullable=True),
    Column("target_retention", Float, nullable=True),
    Column("start_day", Date, nullable=False),
    Column("available_days", Integer, nullable=False),
    Column("status", String(16), nullable=False),
    Column("request_json", JSON, nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("stale_at", UtcDateTime(), nullable=True),
    Column("stale_reason", String(64), nullable=True),
    Column("stale_resolution", String(16), nullable=True),
    UniqueConstraint("user_id", "plan_id", name="uq_revision_plans_user_id_plan_id"),
    CheckConstraint(
        "target_retention IS NULL OR (target_retention > 0 AND target_retention < 1)",
        name="ck_revision_plans_target_retention",
    ),
    CheckConstraint("available_days >= 0", name="ck_revision_plans_available_days"),
    CheckConstraint(
        "status IN ('active', 'archived')",
        name="ck_revision_plans_status",
    ),
    CheckConstraint(
        "stale_resolution IS NULL OR stale_resolution IN ('continue', 'replan')",
        name="ck_revision_plans_stale_resolution",
    ),
)

Index(
    "ix_revision_plans_user_id_created_at",
    revision_plans.c.user_id,
    revision_plans.c.created_at,
)

revision_plan_versions = Table(
    "revision_plan_versions",
    metadata,
    Column("version_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("plan_id", Uuid(as_uuid=True), nullable=False),
    Column("version", Integer, nullable=False),
    Column("reason", String(32), nullable=False),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("capacity_json", JSON, nullable=False),
    Column("forecast_json", JSON, nullable=False),
    Column("plan_json", JSON, nullable=False),
    Column("result_json", JSON, nullable=True),
    Column("diff_json", JSON, nullable=True),
    ForeignKeyConstraint(
        ["user_id", "plan_id"],
        ["revision_plans.user_id", "revision_plans.plan_id"],
        name="fk_revision_plan_versions_user_id_plan_id_revision_plans",
        ondelete="RESTRICT",
    ),
    UniqueConstraint(
        "user_id",
        "version_id",
        name="uq_revision_plan_versions_user_id_version_id",
    ),
    UniqueConstraint(
        "plan_id",
        "version",
        name="uq_revision_plan_versions_plan_id_version",
    ),
    CheckConstraint("version >= 1", name="ck_revision_plan_versions_version"),
)

Index(
    "ix_revision_plan_versions_user_id_created_at",
    revision_plan_versions.c.user_id,
    revision_plan_versions.c.created_at,
)

revision_plan_days = Table(
    "revision_plan_days",
    metadata,
    Column("version_id", Uuid(as_uuid=True), nullable=False),
    Column("user_id", Uuid(as_uuid=True), nullable=False),
    Column("study_day", Date, nullable=False),
    Column("estimated_minutes", Float, nullable=False),
    ForeignKeyConstraint(
        ["user_id", "version_id"],
        ["revision_plan_versions.user_id", "revision_plan_versions.version_id"],
        name="fk_revision_plan_days_user_id_version_id_versions",
        ondelete="RESTRICT",
    ),
    PrimaryKeyConstraint("version_id", "study_day", name="pk_revision_plan_days"),
    CheckConstraint(
        "estimated_minutes >= 0",
        name="ck_revision_plan_days_estimated_minutes",
    ),
)

revision_planned_reviews = Table(
    "revision_planned_reviews",
    metadata,
    Column("version_id", Uuid(as_uuid=True), nullable=False),
    Column("user_id", Uuid(as_uuid=True), nullable=False),
    Column("card_id", Uuid(as_uuid=True), nullable=False),
    Column("study_day", Date, nullable=False),
    Column("reason", String(32), nullable=False),
    Column("predicted_recall_before", Float, nullable=False),
    Column("predicted_recall_at_target", Float, nullable=False),
    Column("stability_before", Float, nullable=False),
    Column("priority_weight", Float, nullable=False),
    ForeignKeyConstraint(
        ["user_id", "version_id"],
        ["revision_plan_versions.user_id", "revision_plan_versions.version_id"],
        name="fk_revision_planned_reviews_user_id_version_id_versions",
        ondelete="RESTRICT",
    ),
    ForeignKeyConstraint(
        ["user_id", "card_id"],
        ["cards.user_id", "cards.card_id"],
        name="fk_revision_planned_reviews_user_id_card_id_cards",
        ondelete="RESTRICT",
    ),
    PrimaryKeyConstraint(
        "version_id",
        "card_id",
        "study_day",
        name="pk_revision_planned_reviews",
    ),
)

Index(
    "ix_revision_planned_reviews_user_id_card_id",
    revision_planned_reviews.c.user_id,
    revision_planned_reviews.c.card_id,
)

revision_capacity_observations = Table(
    "revision_capacity_observations",
    metadata,
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Column("study_day", Date, primary_key=True),
    Column("reviews_completed", Integer, nullable=False),
    Column("minutes_used", Float, nullable=True),
    Column("queue_had_work", Boolean, nullable=False),
    Column("marked_unusual", Boolean, nullable=False),
    Column("is_blackout", Boolean, nullable=False),
    Column("source", String(32), nullable=False),
    Column("day_type", String(16), nullable=False),
    Column("seconds_per_review", Float, nullable=True),
    CheckConstraint(
        "reviews_completed >= 0",
        name="ck_revision_capacity_observations_reviews_completed",
    ),
)

revision_plan_adjustments = Table(
    "revision_plan_adjustments",
    metadata,
    Column("adjustment_id", Uuid(as_uuid=True), primary_key=True),
    Column("user_id", Uuid(as_uuid=True), nullable=False),
    Column("version_id", Uuid(as_uuid=True), nullable=False),
    Column("card_id", Uuid(as_uuid=True), nullable=False),
    Column("old_day", Date, nullable=True),
    Column("new_day", Date, nullable=True),
    Column("kind", String(16), nullable=False),
    Column("reason", String(200), nullable=False),
    ForeignKeyConstraint(
        ["user_id", "version_id"],
        ["revision_plan_versions.user_id", "revision_plan_versions.version_id"],
        name="fk_revision_plan_adjustments_user_id_version_id_versions",
        ondelete="RESTRICT",
    ),
    CheckConstraint(
        "kind IN ('added', 'removed', 'moved')",
        name="ck_revision_plan_adjustments_kind",
    ),
)

Index(
    "ix_revision_plan_adjustments_version_id",
    revision_plan_adjustments.c.version_id,
)
