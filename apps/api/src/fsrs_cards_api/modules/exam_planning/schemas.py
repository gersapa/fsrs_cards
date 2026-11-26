"""Pydantic schemas for the advisory exam-plan API."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from fsrs_cards_api.infrastructure.exam_planning import (
    ExamPlanRecord,
    GradeModelArtifactRecord,
)

MAX_DAILY_ATTEMPTS = 10_000


class ExamPlanScopeSchema(BaseModel):
    preset_ids: list[UUID] = Field(default_factory=list)
    deck_ids: list[UUID] = Field(default_factory=list)
    card_ids: list[UUID] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    include_new_cards: bool = False
    exclude_card_ids: list[UUID] = Field(default_factory=list)


class CreateExamPlanSchema(BaseModel):
    scenario_id: str | None = None
    exam_at: datetime
    plan_start_at: datetime | None = None
    daily_attempt_cap: int | None = Field(
        default=500, ge=0, le=MAX_DAILY_ATTEMPTS
    )
    total_attempt_cap: int | None = Field(default=None, ge=0)
    daily_attempt_caps: dict[date, int] | None = None
    allowed_study_dates: list[date] | None = None
    blackout_dates: list[date] = Field(default_factory=list)
    optimizer: Literal["greedy", "monte_carlo"] = "greedy"
    scope: ExamPlanScopeSchema = Field(default_factory=ExamPlanScopeSchema)
    personalized_model: bool = False
    grade_model_artifact_id: UUID | None = None


class CreateExamPlanFromPolicySchema(CreateExamPlanSchema):
    """Plan creation from one evaluated strategy result (ADR 0185)."""

    policy: str = Field(min_length=1)
    evaluation_rollouts: int = Field(default=10, ge=1, le=1000)
    search_rollouts: int = Field(default=1, ge=1, le=20)
    search_seed: int | None = Field(default=None, ge=0)
    evaluation_seed: int = Field(default=0, ge=0)


class RollingReplanSchema(BaseModel):
    evaluation_rollouts: int = Field(default=10, ge=1, le=1000)
    search_rollouts: int = Field(default=1, ge=1, le=20)
    search_seed: int | None = Field(default=None, ge=0)
    evaluation_seed: int = Field(default=0, ge=0)


class ExamPlanActionOut(BaseModel):
    card_id: str
    plan_order: int
    estimated_marginal_gain: float | None


class ExamPlanDayOut(BaseModel):
    study_date: str
    actions: list[ExamPlanActionOut]
    expected_attempts: int
    attempt_cap: int | None
    remaining_budget: int | None


class ExamPlanNextActionOut(BaseModel):
    card_id: str
    plan_order: int
    estimated_marginal_gain: float | None
    due_at: datetime | None


class ExamPlanBudgetOut(BaseModel):
    study_date: str
    attempts_used: int
    attempts_allowed: int | None
    remaining: int | None
    completed_reviews: int


class ExamPlanOut(BaseModel):
    plan_id: UUID
    status: str
    exam_at: datetime
    plan_start_at: datetime
    time_zone: str
    optimizer: str
    daily_attempt_cap: int | None
    snapshot_fingerprint: str
    engine_id: str
    engine_version: str
    memory_model_id: str
    memory_model_version: str
    created_at: datetime
    superseded_at: datetime | None
    supersedes_plan_id: UUID | None
    days: list[ExamPlanDayOut]
    predictions: dict[str, Any]
    warnings: list[str]
    request: dict[str, Any]
    stale: bool = False
    stale_reason: str | None = None
    next_action: ExamPlanNextActionOut | None = None
    advisory_reason: str | None = None
    budget: ExamPlanBudgetOut | None = None
    grade_model: dict[str, Any] | None = None


class GradeModelArtifactOut(BaseModel):
    """A stored fitted model; aggregate data only, never review rows."""

    artifact_id: UUID
    created_at: datetime
    model_id: str
    model_version: str
    source: str
    label: str
    artifact_hash: str
    personalized: bool
    sufficient: bool
    total_observations: int
    test_observations: int
    export: dict[str, Any]
    grade_model: dict[str, Any]


def grade_model_artifact_out(
    record: GradeModelArtifactRecord,
) -> GradeModelArtifactOut:
    return GradeModelArtifactOut(
        artifact_id=record.artifact_id,
        created_at=record.created_at,
        model_id=record.model_id,
        model_version=record.model_version,
        source=record.source,
        label=record.label,
        artifact_hash=record.artifact_hash,
        personalized=record.personalized,
        sufficient=record.sufficient,
        total_observations=record.total_observations,
        test_observations=record.test_observations,
        export=dict(record.export),
        grade_model=dict(record.disclosure),
    )


def _action_fields(action: dict[str, Any]) -> dict[str, Any]:
    """App-facing action fields; legacy stored rows still carry ``priority``."""
    data = dict(action)
    if "plan_order" not in data and "priority" in data:
        data["plan_order"] = data.pop("priority")
    return data


def exam_plan_out(
    record: ExamPlanRecord,
    *,
    stale: bool = False,
    stale_reason: str | None = None,
    next_action: dict[str, Any] | None = None,
    advisory_reason: str | None = None,
    budget: dict[str, Any] | None = None,
) -> ExamPlanOut:
    result = record.result
    days = [
        ExamPlanDayOut(
            study_date=str(day["study_date"]),
            actions=[
                ExamPlanActionOut(**_action_fields(action))
                for action in day.get("actions", [])
            ],
            expected_attempts=int(day["expected_attempts"]),
            attempt_cap=day.get("attempt_cap"),
            remaining_budget=day.get("remaining_budget"),
        )
        for day in result.get("days", [])
    ]
    return ExamPlanOut(
        plan_id=record.plan_id,
        status=record.status,
        exam_at=record.exam_at,
        plan_start_at=record.plan_start_at,
        time_zone=record.time_zone,
        optimizer=record.optimizer,
        daily_attempt_cap=record.daily_attempt_cap,
        snapshot_fingerprint=record.snapshot_fingerprint,
        engine_id=record.engine_id,
        engine_version=record.engine_version,
        memory_model_id=record.memory_model_id,
        memory_model_version=record.memory_model_version,
        created_at=record.created_at,
        superseded_at=record.superseded_at,
        supersedes_plan_id=record.supersedes_plan_id,
        days=days,
        predictions=dict(result.get("predictions") or {}),
        warnings=[str(warning) for warning in result.get("warnings", [])],
        request=dict(record.request),
        stale=stale,
        stale_reason=stale_reason,
        next_action=(
            None
            if next_action is None
            else ExamPlanNextActionOut(**_action_fields(next_action))
        ),
        advisory_reason=advisory_reason,
        budget=(
            None if budget is None else ExamPlanBudgetOut(**budget)
        ),
        grade_model=(
            None
            if not isinstance(result.get("grade_model"), dict)
            else dict(result["grade_model"])
        ),
    )
