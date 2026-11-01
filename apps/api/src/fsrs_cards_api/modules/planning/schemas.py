"""Request/response schemas for exam planning."""

from __future__ import annotations

from datetime import date, datetime, time
from typing import Any, Literal
from uuid import UUID

from exam_revision.domain.models import Plan, PlanResult
from pydantic import BaseModel, Field

from fsrs_cards_api.infrastructure.planning.serialization import (
    capacity_to_dict,
    forecast_to_dict,
)
from fsrs_cards_api.modules.planning.models import PlanMetadata


class PlanScopeSchema(BaseModel):
    preset_ids: list[UUID] = Field(default_factory=list)
    card_ids: list[UUID] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    include_new_cards: bool = False
    exclude_card_ids: list[UUID] = Field(default_factory=list)
    deck_ids: list[UUID] = Field(default_factory=list)
    include_subdecks: bool = True


class WindowSelectorSchema(BaseModel):
    start_day: date | None = None
    available_days: int | None = Field(default=None, ge=0, le=3660)
    include_target_day: bool = False


class CreatePlanSchema(WindowSelectorSchema):
    target_at: datetime
    target_timezone: str = Field(min_length=1, max_length=64)
    label: str | None = Field(default=None, max_length=200)
    target_retention: float | None = Field(default=0.9, gt=0, lt=1)
    time_per_day_minutes: int | None = Field(default=60, gt=0)
    max_reviews_per_day: int | None = Field(default=None, ge=0)
    scope: PlanScopeSchema = Field(default_factory=PlanScopeSchema)
    blackout_before_target_days: int = Field(default=0, ge=0, le=3660)
    session_time_local: time = time(9, 0)
    allow_second_pass: bool = True


class PlanWindowSchema(WindowSelectorSchema):
    target_at: datetime


class PlanWindowOut(BaseModel):
    target_day: date
    start_day: date
    available_days: int


class StaleResolutionSchema(BaseModel):
    resolution: Literal["continue", "replan"]


class ForecastOut(BaseModel):
    mean: float
    median: float
    p10: float
    share_at_or_above_target: float
    coverage: float
    cards_reviewed: int
    cards_skipped: int
    model: str
    weighted: bool


class CapacityOut(BaseModel):
    reviews_per_day: float
    minutes_per_day: float | None
    source: str
    valid_days: int
    confidence: str
    window_days: int
    seconds_per_review: float | None
    censored_days: int


class PlanWarningOut(BaseModel):
    kind: str
    message: str
    severity: str


class PlanOptionOut(BaseModel):
    kind: str
    description: str
    required_reviews_per_day: float | None
    required_minutes_per_day: float | None
    expected_mean: float | None
    expected_p10: float | None
    cards_to_drop: int | None
    extra_days_needed: int | None


class PlannedReviewOut(BaseModel):
    card_id: UUID
    study_day: date
    reason: str
    predicted_recall_before: float
    predicted_recall_at_target: float
    stability_before: float
    priority_weight: float


class PlanDayOut(BaseModel):
    study_day: date
    review_count: int
    estimated_minutes: float
    reviews: list[PlannedReviewOut]


class PlanStaleOut(BaseModel):
    at: datetime
    reason: str
    resolution: str | None


class PlanOut(BaseModel):
    plan_id: UUID
    version: int
    created_at: datetime
    reason: str
    target_at: datetime
    target_timezone: str
    target_label: str | None
    start_day: date
    available_days: int
    target_retention: float | None
    days: list[PlanDayOut]
    skipped_card_ids: list[UUID]
    forecast: ForecastOut
    capacity: CapacityOut
    feasible: bool
    gap_to_target: float | None
    warnings: list[PlanWarningOut]
    options: list[PlanOptionOut]
    all_good_forecast: ForecastOut | None
    stale: PlanStaleOut | None


class PlanVersionOut(BaseModel):
    plan_id: UUID
    version: int
    reason: str
    created_at: datetime
    forecast: ForecastOut
    capacity: CapacityOut
    total_reviews: int


def _forecast_out(data: dict[str, Any]) -> ForecastOut:
    return ForecastOut(**data)


def _capacity_out(data: dict[str, Any]) -> CapacityOut:
    return CapacityOut(**data)


def plan_out(
    plan: Plan,
    summary: dict[str, Any] | None,
    metadata: PlanMetadata | None,
) -> PlanOut:
    summary = summary or {}
    target_retention = plan.request.target_retention
    fallback_feasible = (
        target_retention is None
        or plan.forecast.mean + 1e-12 >= target_retention
    )
    return PlanOut(
        plan_id=plan.plan_id,
        version=plan.version,
        created_at=plan.created_at,
        reason=plan.reason.value,
        target_at=plan.request.target.at_utc,
        target_timezone=plan.request.target.timezone,
        target_label=plan.request.target.label,
        start_day=plan.request.start_day.value,
        available_days=plan.request.available_days,
        target_retention=target_retention,
        days=[
            PlanDayOut(
                study_day=day.study_day.value,
                review_count=len(day.reviews),
                estimated_minutes=day.estimated_minutes,
                reviews=[
                    PlannedReviewOut(
                        card_id=review.card_id,
                        study_day=review.study_day.value,
                        reason=review.reason.value,
                        predicted_recall_before=review.predicted_recall_before,
                        predicted_recall_at_target=review.predicted_recall_at_target,
                        stability_before=review.stability_before,
                        priority_weight=review.priority_weight,
                    )
                    for review in day.reviews
                ],
            )
            for day in plan.days
        ],
        skipped_card_ids=list(plan.skipped_card_ids),
        forecast=_forecast_out(forecast_to_dict(plan.forecast)),
        capacity=_capacity_out(capacity_to_dict(plan.capacity)),
        feasible=bool(summary.get("feasible", fallback_feasible)),
        gap_to_target=(
            summary.get("gap_to_target")
            if summary
            else (
                None
                if target_retention is None
                else target_retention - plan.forecast.mean
            )
        ),
        warnings=[PlanWarningOut(**item) for item in summary.get("warnings", [])],
        options=[PlanOptionOut(**item) for item in summary.get("options", [])],
        all_good_forecast=(
            _forecast_out(summary["all_good_forecast"])
            if summary.get("all_good_forecast") is not None
            else None
        ),
        stale=(
            PlanStaleOut(
                at=metadata.stale_at,
                reason=metadata.stale_reason or "",
                resolution=metadata.stale_resolution,
            )
            if metadata is not None and metadata.stale_at is not None
            else None
        ),
    )


def plan_result_out(
    result: PlanResult,
    metadata: PlanMetadata | None,
) -> PlanOut:
    return plan_out(
        result.plan,
        {
            "feasible": result.feasible,
            "gap_to_target": result.gap_to_target,
            "warnings": [
                {
                    "kind": warning.kind.value,
                    "message": warning.message,
                    "severity": warning.severity.value,
                }
                for warning in result.warnings
            ],
            "options": [
                {
                    "kind": option.kind.value,
                    "description": option.description,
                    "required_reviews_per_day": option.required_reviews_per_day,
                    "required_minutes_per_day": option.required_minutes_per_day,
                    "expected_mean": option.expected_mean,
                    "expected_p10": option.expected_p10,
                    "cards_to_drop": option.cards_to_drop,
                    "extra_days_needed": option.extra_days_needed,
                }
                for option in result.options
            ],
            "all_good_forecast": (
                forecast_to_dict(result.all_good_forecast)
                if result.all_good_forecast is not None
                else None
            ),
        },
        metadata,
    )
