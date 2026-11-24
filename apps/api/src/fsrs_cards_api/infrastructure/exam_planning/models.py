"""App-owned exam plan snapshots.

A plan is an immutable advisory result plus the request that produced it. A
replan inserts a new row and marks the previous row superseded; no row here is
ever tied to a card's scheduling state.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Integer,
    String,
    Table,
    UniqueConstraint,
    Uuid,
    false,
)

from fsrs_cards_api.infrastructure.database.base import UtcDateTime, metadata

exam_plans = Table(
    "exam_plans",
    metadata,
    Column("plan_id", Uuid(as_uuid=True), primary_key=True),
    Column(
        "user_id",
        Uuid(as_uuid=True),
        ForeignKey("users.user_id", ondelete="RESTRICT"),
        nullable=False,
    ),
    Column("status", String(16), nullable=False),
    Column("exam_at", UtcDateTime(), nullable=False),
    Column("plan_start_at", UtcDateTime(), nullable=False),
    Column("time_zone", String(64), nullable=False),
    Column("optimizer", String(32), nullable=False),
    Column("daily_attempt_cap", Integer, nullable=True),
    Column("request_json", JSON, nullable=False),
    Column("result_json", JSON, nullable=False),
    Column("snapshot_fingerprint", String(64), nullable=False),
    Column("engine_id", String(64), nullable=False),
    Column("engine_version", String(32), nullable=False),
    Column("memory_model_id", String(64), nullable=False),
    Column("memory_model_version", String(32), nullable=False),
    Column("grade_model_id", String(64), nullable=True),
    Column("grade_model_version", String(128), nullable=True),
    Column("grade_model_source", String(16), nullable=True),
    Column("grade_model_artifact_hash", String(64), nullable=True),
    Column("grade_model_label", String(64), nullable=True),
    Column(
        "grade_model_personalized",
        Boolean,
        nullable=False,
        server_default=false(),
    ),
    Column("created_at", UtcDateTime(), nullable=False),
    Column("superseded_at", UtcDateTime(), nullable=True),
    Column("supersedes_plan_id", Uuid(as_uuid=True), nullable=True),
    UniqueConstraint("user_id", "plan_id", name="uq_exam_plans_user_id_plan_id"),
    CheckConstraint(
        "status IN ('feasible', 'infeasible', 'partial', 'unsupported', "
        "'stale', 'insufficient_data')",
        name="ck_exam_plans_status",
    ),
    CheckConstraint(
        "daily_attempt_cap IS NULL OR daily_attempt_cap >= 0",
        name="ck_exam_plans_daily_attempt_cap",
    ),
)

Index(
    "ix_exam_plans_user_id_created_at",
    exam_plans.c.user_id,
    exam_plans.c.created_at,
)


@dataclass(frozen=True, slots=True)
class ExamPlanRecord:
    plan_id: UUID
    user_id: UUID
    status: str
    exam_at: datetime
    plan_start_at: datetime
    time_zone: str
    optimizer: str
    daily_attempt_cap: int | None
    request: dict[str, Any]
    result: dict[str, Any]
    snapshot_fingerprint: str
    engine_id: str
    engine_version: str
    memory_model_id: str
    memory_model_version: str
    grade_model_id: str | None
    grade_model_version: str | None
    grade_model_source: str | None
    grade_model_artifact_hash: str | None
    grade_model_label: str | None
    grade_model_personalized: bool
    created_at: datetime
    superseded_at: datetime | None = None
    supersedes_plan_id: UUID | None = None
