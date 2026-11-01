"""App-owned planning DTOs and commands."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, time
from typing import Literal
from uuid import UUID

from fsrs_core.kernel.ids import CardId, PresetId, UserId
from fsrs_core.kernel.study_day import StudyDay


@dataclass(frozen=True, slots=True)
class PlanScopeCommand:
    preset_ids: tuple[PresetId, ...] = ()
    card_ids: tuple[CardId, ...] = ()
    tags: tuple[str, ...] = ()
    include_new_cards: bool = False
    exclude_card_ids: tuple[CardId, ...] = ()
    deck_ids: tuple[UUID, ...] = ()
    include_subdecks: bool = True


@dataclass(frozen=True, slots=True)
class CreatePlanCommand:
    target_at: datetime
    target_timezone: str
    start_day: StudyDay | None = None
    available_days: int | None = None
    target_retention: float | None = 0.9
    include_target_day: bool = False
    time_per_day_minutes: int | None = 60
    max_reviews_per_day: int | None = None
    scope: PlanScopeCommand = field(default_factory=PlanScopeCommand)
    blackout_before_target_days: int = 0
    session_time_local: time = time(9, 0)
    allow_second_pass: bool = True
    label: str | None = None


@dataclass(frozen=True, slots=True)
class PlanMetadata:
    plan_id: UUID
    user_id: UserId
    target_at: datetime
    target_timezone: str
    target_label: str | None
    target_retention: float | None
    start_day: StudyDay
    available_days: int
    status: str
    created_at: datetime
    stale_at: datetime | None
    stale_reason: str | None
    stale_resolution: Literal["continue", "replan"] | None
