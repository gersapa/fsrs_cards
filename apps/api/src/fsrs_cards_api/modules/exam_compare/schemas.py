"""Pydantic schemas for the read-only four-policy comparison API."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from fsrs_cards_api.infrastructure.exam_optimizer.comparison import (
    DEFAULT_COMPARISON_POLICIES,
)
from fsrs_cards_api.infrastructure.exam_optimizer.result import PolicyComparisonView
from fsrs_cards_api.modules.exam_planning.schemas import (
    MAX_DAILY_ATTEMPTS,
    ExamPlanScopeSchema,
)


class CompareExamPoliciesSchema(BaseModel):
    """The plan request fields the comparison supports, plus sampling.

    Review-time caps are unsupported by the optimizer contract (ADR-0015/0034),
    so the comparison request deliberately omits them.
    """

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
    policies: list[str] = Field(
        default_factory=lambda: list(DEFAULT_COMPARISON_POLICIES)
    )
    evaluation_rollouts: int = Field(default=10, ge=1, le=1000)
    search_rollouts: int = Field(default=1, ge=1, le=20)
    search_seed: int | None = Field(default=None, ge=0)
    evaluation_seed: int = Field(default=0, ge=0)


class PolicyComparisonOut(BaseModel):
    run_id: str
    scenario_id: str
    snapshot_fingerprint: str
    source_fingerprint: str
    policies: list[str]
    primary_comparison: str
    warnings: list[str]
    payload: dict[str, Any]
    grade_model: dict[str, Any] | None = None


def policy_comparison_out(view: PolicyComparisonView) -> PolicyComparisonOut:
    return PolicyComparisonOut(
        run_id=view.run_id,
        scenario_id=view.scenario_id,
        snapshot_fingerprint=view.snapshot_fingerprint,
        source_fingerprint=view.source_fingerprint,
        policies=list(view.policies),
        primary_comparison=view.primary_comparison,
        warnings=list(view.warnings),
        payload=dict(view.payload),
        grade_model=view.grade_model,
    )
