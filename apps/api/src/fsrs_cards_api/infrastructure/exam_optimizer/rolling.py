"""Rolling replanning over the app's actual review ledger.

The optimizer receives a progress ledger derived only from real review logs.
Completed reviews are never replayed, and consumed attempts are subtracted from
the remaining horizon by the library.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date, datetime
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import (
    ALL_POLICIES,
    InvalidScenario,
    PolicyComparisonOptions,
    PolicyId,
    ProgressLedger,
    normalize_policy_id,
    rolling_replan,
)
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.fsrs_adapter.models import review_logs
from fsrs_cards_api.infrastructure.fsrs_adapter.review_order import review_log_order

from .errors import ExamOptimizerError
from .factory import resolve_grade_model_choice
from .result import ExamPlanView
from .scenario import ExamPlanRequest, build_exam_scenario
from .snapshot import build_memory_snapshot, read_user_settings


def read_completed_card_ids(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    since: datetime,
) -> set[str]:
    """Card ids with a real review since the plan was created."""
    with session_factory() as session:
        rows = session.execute(
            select(review_logs.c.card_id).where(
                review_logs.c.user_id == user_id,
                review_logs.c.review_time >= since,
            )
        ).all()
    return {str(row.card_id) for row in rows}


def read_progress_ledger(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    since: datetime,
    snapshot_fingerprint: str,
    existing_plan_id: UUID,
) -> ProgressLedger:
    """Build the library ledger from real reviews after plan creation."""
    with session_factory() as session:
        query = select(
            review_logs.c.log_id,
            review_logs.c.review_time,
            review_logs.c.study_day,
            review_logs.c.state_before,
            review_logs.c.duration_ms,
        ).where(
            review_logs.c.user_id == user_id,
            review_logs.c.review_time >= since,
        )
        query = query.order_by(*review_log_order())
        rows = session.execute(query).all()

    completed = tuple(str(row.log_id) for row in rows)
    attempts: dict[date, int] = {}
    seconds: dict[date, float] = {}
    new_cards: dict[date, int] = {}
    last_review: datetime | None = None
    for row in rows:
        day = row.study_day
        attempts[day] = attempts.get(day, 0) + 1
        if row.duration_ms is not None:
            seconds[day] = seconds.get(day, 0.0) + row.duration_ms / 1000.0
        if row.state_before == 0:
            new_cards[day] = new_cards.get(day, 0) + 1
        if last_review is None or row.review_time > last_review:
            last_review = row.review_time

    return ProgressLedger(
        current_snapshot_fingerprint=snapshot_fingerprint,
        completed_review_ids=completed,
        attempts_used_by_study_day=attempts,
        seconds_used_by_study_day=seconds,
        committed_new_cards_by_day=new_cards,
        last_real_review_at=last_review,
        existing_plan_id=str(existing_plan_id),
    )


def rolling_replan_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    request: ExamPlanRequest,
    *,
    now: datetime,
    since: datetime,
    existing_plan_id: UUID,
    options: PolicyComparisonOptions | None = None,
    policies: tuple[PolicyId, ...] = ALL_POLICIES,
    policy: str | PolicyId = PolicyId.FULLY_OPTIMIZED,
    personalized_model: bool = False,
    stored_model_json: Mapping[str, object] | None = None,
    stored_disclosure: Mapping[str, object] | None = None,
) -> ExamPlanView:
    """Run the library's rolling replan and map the chosen policy result."""
    try:
        selected = normalize_policy_id(policy)
    except InvalidScenario as exc:
        raise ExamOptimizerError(str(exc)) from exc
    settings = read_user_settings(session_factory, user_id)
    snapshot = build_memory_snapshot(
        session_factory,
        user_id,
        now=now,
        scope=request.scope,
        snapshot_id=request.snapshot_id,
    )
    model, disclosure, _personalized = resolve_grade_model_choice(
        session_factory,
        user_id,
        personalized_model=personalized_model,
        stored_model_json=stored_model_json,
        stored_disclosure=stored_disclosure,
    )
    scenario = build_exam_scenario(settings, request)
    ledger = read_progress_ledger(
        session_factory,
        user_id,
        since=since,
        snapshot_fingerprint=snapshot.fingerprint(),
        existing_plan_id=existing_plan_id,
    )
    try:
        comparison = rolling_replan(
            snapshot,
            scenario,
            ledger,
            policies=policies,
            options=options,
            replan_at=now,
            grade_model=model,
        )
    except (InvalidScenario, ValueError) as exc:
        raise ExamOptimizerError(str(exc)) from exc
    result = comparison.result_for(selected)
    if result is None:
        raise ExamOptimizerError(
            f"The library returned no {selected.value} result."
        )
    return ExamPlanView.from_policy_result(
        comparison,
        result,
        source_fingerprint=snapshot.source_fingerprint,
        snapshot_card_count=snapshot.eligible_card_count,
        request_optimizer=request.optimizer,
        completed_reviews=len(ledger.completed_review_ids),
        attempts_used_by_study_day=ledger.attempts_used_by_study_day,
        grade_model=disclosure,
    )


__all__ = ["read_progress_ledger", "rolling_replan_for_user"]
