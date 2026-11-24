"""Commands for the advisory exam-plan service."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID


@dataclass(frozen=True, slots=True)
class ExamPlanScopeCommand:
    preset_ids: tuple[UUID, ...] = ()
    deck_ids: tuple[UUID, ...] = ()
    card_ids: tuple[UUID, ...] = ()
    tags: tuple[str, ...] = ()
    include_new_cards: bool = False
    exclude_card_ids: tuple[UUID, ...] = ()


@dataclass(frozen=True, slots=True)
class ExamPlanAdvisory:
    """Read-only next-card and budget view for the advisory mode."""

    stale: bool
    next_action: dict[str, Any] | None
    reason: str | None
    budget: dict[str, Any] | None


@dataclass(frozen=True, slots=True)
class CreateExamPlanCommand:
    exam_at: datetime
    plan_start_at: datetime | None = None
    scenario_id: str | None = None
    daily_attempt_cap: int | None = 500
    total_attempt_cap: int | None = None
    daily_attempt_caps: dict[date, int] | None = None
    allowed_study_dates: tuple[date, ...] | None = None
    blackout_dates: tuple[date, ...] = ()
    optimizer: Literal["greedy", "monte_carlo"] = "greedy"
    scope: ExamPlanScopeCommand = field(default_factory=ExamPlanScopeCommand)
    policy: str | None = None
    personalized_model: bool = False
    grade_model_artifact_id: UUID | None = None
