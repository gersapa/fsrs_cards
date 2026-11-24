"""Small composition helper for the read-only optimizer adapter."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime

from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import (
    ALL_POLICIES,
    InvalidScenario,
    PolicyComparisonOptions,
    PolicyId,
    UnsupportedCapability,
    compare_policies,
    normalize_policy_id,
    optimize_schedule,
)
from sqlalchemy.orm import Session, sessionmaker

from .errors import ExamOptimizerError
from .result import ExamPlanView, PolicyComparisonView
from .scenario import ExamPlanRequest, build_exam_scenario
from .selection import grade_model_disclosure, select_grade_model_for_user
from .snapshot import build_memory_snapshot, read_user_settings


def optimize_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    request: ExamPlanRequest,
    *,
    now: datetime,
    personalized_model: bool = False,
) -> ExamPlanView:
    """Build a snapshot, run the optimizer, and return the app view.

    The call is read-only: the snapshot adapter opens the session factory for
    reads, and the optimizer receives only neutral DTOs. The grade model is the
    generic preset unless ``personalized_model`` explicitly opts in.
    """
    settings = read_user_settings(session_factory, user_id)
    snapshot = build_memory_snapshot(
        session_factory,
        user_id,
        now=now,
        scope=request.scope,
        snapshot_id=request.snapshot_id,
    )
    selection = select_grade_model_for_user(
        session_factory,
        user_id,
        personalized_opt_in=personalized_model,
    )
    scenario = build_exam_scenario(settings, request)
    try:
        result = optimize_schedule(
            snapshot,
            scenario,
            optimizer=request.optimizer,
            grade_model=(
                selection.model
                if request.optimizer == "monte_carlo"
                else None
            ),
        )
    except (InvalidScenario, UnsupportedCapability) as exc:
        raise ExamOptimizerError(str(exc)) from exc
    view = ExamPlanView.from_result(
        result,
        source_fingerprint=snapshot.source_fingerprint,
        grade_model=grade_model_disclosure(selection),
    )
    if personalized_model and request.optimizer != "monte_carlo":
        view = replace(
            view,
            warnings=view.warnings
            + (
                "personalized_model_greedy_no_effect: the greedy engine does "
                "not use a grade model; choose Monte Carlo to apply the "
                "personalized fit.",
            ),
        )
    return view


def compare_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    request: ExamPlanRequest,
    *,
    now: datetime,
    policies: Sequence[str | PolicyId] = ALL_POLICIES,
    options: PolicyComparisonOptions | None = None,
    personalized_model: bool = False,
) -> PolicyComparisonView:
    """Run the four-policy shadow comparison read-only.

    This is the transition plan's shadow step: no route, pane, persistence, or
    review-path change. The caller owns any diagnostic logging or report. All
    four policies share the selected grade model.
    """
    settings = read_user_settings(session_factory, user_id)
    snapshot = build_memory_snapshot(
        session_factory,
        user_id,
        now=now,
        scope=request.scope,
        snapshot_id=request.snapshot_id,
    )
    selection = select_grade_model_for_user(
        session_factory,
        user_id,
        personalized_opt_in=personalized_model,
    )
    scenario = build_exam_scenario(settings, request)
    try:
        result = compare_policies(
            snapshot,
            scenario,
            policies,
            options=options,
            grade_model=selection.model,
        )
    except (InvalidScenario, UnsupportedCapability) as exc:
        raise ExamOptimizerError(str(exc)) from exc
    return PolicyComparisonView.from_result(
        result,
        source_fingerprint=snapshot.source_fingerprint,
        grade_model=grade_model_disclosure(selection),
    )


def evaluate_policy_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    request: ExamPlanRequest,
    *,
    now: datetime,
    policy: str,
    options: PolicyComparisonOptions | None = None,
    personalized_model: bool = False,
) -> ExamPlanView:
    """Evaluate one policy and map it into the active-plan shape.

    The comparison is re-evaluated from the current snapshot, so activating a
    strategy is a fresh advisory plan, not a replay of the comparison payload.
    """
    try:
        normalized = normalize_policy_id(policy)
    except InvalidScenario as exc:
        raise ExamOptimizerError(str(exc)) from exc
    if normalized is PolicyId.NO_REVIEWS:
        raise ExamOptimizerError(
            "NO_REVIEWS has no study schedule and cannot become an active plan."
        )
    settings = read_user_settings(session_factory, user_id)
    snapshot = build_memory_snapshot(
        session_factory,
        user_id,
        now=now,
        scope=request.scope,
        snapshot_id=request.snapshot_id,
    )
    selection = select_grade_model_for_user(
        session_factory,
        user_id,
        personalized_opt_in=personalized_model,
    )
    scenario = build_exam_scenario(settings, request)
    try:
        comparison = compare_policies(
            snapshot,
            scenario,
            ALL_POLICIES,
            options=options,
            grade_model=selection.model,
        )
    except (InvalidScenario, UnsupportedCapability) as exc:
        raise ExamOptimizerError(str(exc)) from exc
    result = comparison.result_for(normalized)
    if result is None:
        raise ExamOptimizerError(
            f"The optimizer returned no {normalized.value} result."
        )
    if result.status.value not in ("feasible", "partial"):
        raise ExamOptimizerError(
            f"The {normalized.value} result is {result.status.value} and cannot "
            "become an active plan."
        )
    return ExamPlanView.from_policy_result(
        comparison,
        result,
        source_fingerprint=snapshot.source_fingerprint,
        snapshot_card_count=len(snapshot.cards),
        request_optimizer=request.optimizer,
        grade_model=grade_model_disclosure(selection),
    )
