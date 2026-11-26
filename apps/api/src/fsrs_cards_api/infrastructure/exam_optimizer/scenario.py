"""Build neutral exam scenarios from app settings and a request."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from fsrs_core.domain.settings import UserSettings
from fsrs_exam_optimizer import (
    ExamScenario,
    InvalidScenario,
    NewCardPolicy,
    PolicyComparisonOptions,
    Scope,
)

from .errors import ScenarioInvalid
from .snapshot import SnapshotScope

MAX_PLANNING_HORIZON_DAYS = 366


@dataclass(frozen=True, slots=True)
class ExamPlanRequest:
    """The app's request for one read-only plan."""

    scenario_id: str
    exam_at: datetime
    plan_start_at: datetime
    daily_attempt_cap: int | None = 500
    daily_attempt_caps: dict[date, int] | None = None
    total_attempt_cap: int | None = None
    allowed_study_dates: tuple[date, ...] | None = None
    blackout_dates: tuple[date, ...] = ()
    scope: SnapshotScope = field(default_factory=SnapshotScope)
    snapshot_id: str | None = None
    optimizer: str = "greedy"
    personalized_model: bool = False
    grade_model_artifact_id: UUID | None = None
    policy: str | None = None
    policy_options: PolicyComparisonOptions | None = None


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def build_exam_scenario(
    settings: UserSettings,
    request: ExamPlanRequest,
) -> ExamScenario:
    """Convert an app request into the optimizer's neutral scenario."""
    horizon = _utc(request.exam_at) - _utc(request.plan_start_at)
    if horizon > timedelta(days=MAX_PLANNING_HORIZON_DAYS):
        raise ScenarioInvalid(
            "The revision window can span at most 12 months."
        )
    try:
        return ExamScenario(
            scenario_id=request.scenario_id,
            exam_at=request.exam_at,
            plan_start_at=request.plan_start_at,
            time_zone=settings.timezone,
            day_start_hour=settings.day_start_hour,
            allowed_study_dates=request.allowed_study_dates,
            blackout_dates=request.blackout_dates,
            daily_attempt_cap=(
                None
                if request.daily_attempt_caps is not None
                else request.daily_attempt_cap
            ),
            daily_attempt_caps=request.daily_attempt_caps,
            total_attempt_cap=request.total_attempt_cap,
            scope=Scope(
                include_decks=tuple(str(deck) for deck in request.scope.deck_ids),
                # The snapshot pre-filter already matches a tag or its nested
                # descendants ("parent" covers "parent::child"). The library's
                # include_tags is an exact set intersection, so passing the
                # requested tags again would drop nested-only cards.
                include_tags=(),
                include_card_ids=tuple(
                    str(card) for card in request.scope.card_ids
                ),
                exclude_card_ids=tuple(
                    str(card) for card in request.scope.exclude_card_ids
                ),
                exclude_suspended=True,
                exclude_buried=False,
            ),
            new_card_policy=NewCardPolicy(mode="none"),
        )
    except InvalidScenario as exc:
        raise ScenarioInvalid(str(exc)) from exc
