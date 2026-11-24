"""Small composition helper for the read-only optimizer adapter."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime

from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import (
    ALL_POLICIES,
    InvalidScenario,
    PolicyComparisonOptions,
    PolicyId,
    UnsupportedCapability,
    compare_policies,
    optimize_schedule,
)
from sqlalchemy.orm import Session, sessionmaker

from .errors import ExamOptimizerError
from .result import ExamPlanView, PolicyComparisonView
from .scenario import ExamPlanRequest, build_exam_scenario
from .snapshot import build_memory_snapshot, read_user_settings


def optimize_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    request: ExamPlanRequest,
    *,
    now: datetime,
) -> ExamPlanView:
    """Build a snapshot, run the optimizer, and return the app view.

    The call is read-only: the snapshot adapter opens the session factory for
    reads, and the optimizer receives only neutral DTOs.
    """
    settings = read_user_settings(session_factory, user_id)
    snapshot = build_memory_snapshot(
        session_factory,
        user_id,
        now=now,
        scope=request.scope,
        snapshot_id=request.snapshot_id,
    )
    scenario = build_exam_scenario(settings, request)
    try:
        result = optimize_schedule(
            snapshot,
            scenario,
            optimizer=request.optimizer,
        )
    except (InvalidScenario, UnsupportedCapability) as exc:
        raise ExamOptimizerError(str(exc)) from exc
    return ExamPlanView.from_result(
        result,
        source_fingerprint=snapshot.source_fingerprint,
    )


def compare_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    request: ExamPlanRequest,
    *,
    now: datetime,
    policies: Sequence[str | PolicyId] = ALL_POLICIES,
    options: PolicyComparisonOptions | None = None,
) -> PolicyComparisonView:
    """Run the four-policy shadow comparison read-only.

    This is the transition plan's shadow step: no route, pane, persistence, or
    review-path change. The caller owns any diagnostic logging or report.
    """
    settings = read_user_settings(session_factory, user_id)
    snapshot = build_memory_snapshot(
        session_factory,
        user_id,
        now=now,
        scope=request.scope,
        snapshot_id=request.snapshot_id,
    )
    scenario = build_exam_scenario(settings, request)
    try:
        result = compare_policies(
            snapshot,
            scenario,
            policies,
            options=options,
        )
    except (InvalidScenario, UnsupportedCapability) as exc:
        raise ExamOptimizerError(str(exc)) from exc
    return PolicyComparisonView.from_result(result)
