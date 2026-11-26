"""Small composition helper for the read-only optimizer adapter."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any

from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import (
    ALL_POLICIES,
    FittedGradeModel,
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


def resolve_grade_model_choice(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    personalized_model: bool,
    stored_model_json: Mapping[str, object] | None,
    stored_disclosure: Mapping[str, object] | None,
) -> tuple[Any, dict[str, Any], bool]:
    """Resolve the model a request should use.

    A stored artifact is already fitted and content-free, so it is loaded as-is
    and wins over the live-history selection. Otherwise the adapter selects from
    the user's reset-safe history as before.
    """

    if stored_model_json is not None:
        try:
            model = FittedGradeModel.from_dict(stored_model_json)
        except InvalidScenario as exc:
            raise ExamOptimizerError(
                f"The stored grade model is invalid: {exc}"
            ) from exc
        disclosure = dict(stored_disclosure or {})
        personalized = bool(disclosure.get("personalized", True))
        disclosure["personalized"] = personalized
        disclosure["mode"] = "personalized" if personalized else "fallback"
        return model, disclosure, personalized

    selection = select_grade_model_for_user(
        session_factory,
        user_id,
        personalized_opt_in=personalized_model,
    )
    return (
        selection.model,
        grade_model_disclosure(selection),
        selection.personalized,
    )


def optimize_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    request: ExamPlanRequest,
    *,
    now: datetime,
    personalized_model: bool = False,
    stored_model_json: Mapping[str, object] | None = None,
    stored_disclosure: Mapping[str, object] | None = None,
) -> ExamPlanView:
    """Build a snapshot, run the optimizer, and return the app view.

    The call is read-only: the snapshot adapter opens the session factory for
    reads, and the optimizer receives only neutral DTOs. The grade model is the
    generic preset unless ``personalized_model`` opts in or a stored fitted
    model is supplied.
    """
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
    try:
        result = optimize_schedule(
            snapshot,
            scenario,
            optimizer=request.optimizer,
            grade_model=model,
        )
    except (InvalidScenario, UnsupportedCapability) as exc:
        raise ExamOptimizerError(str(exc)) from exc
    return ExamPlanView.from_result(
        result,
        source_fingerprint=snapshot.source_fingerprint,
        grade_model=disclosure,
    )


def compare_for_user(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    request: ExamPlanRequest,
    *,
    now: datetime,
    policies: Sequence[str | PolicyId] = ALL_POLICIES,
    options: PolicyComparisonOptions | None = None,
    personalized_model: bool = False,
    stored_model_json: Mapping[str, object] | None = None,
    stored_disclosure: Mapping[str, object] | None = None,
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
    model, disclosure, _personalized = resolve_grade_model_choice(
        session_factory,
        user_id,
        personalized_model=personalized_model,
        stored_model_json=stored_model_json,
        stored_disclosure=stored_disclosure,
    )
    scenario = build_exam_scenario(settings, request)
    try:
        result = compare_policies(
            snapshot,
            scenario,
            policies,
            options=options,
            grade_model=model,
        )
    except (InvalidScenario, UnsupportedCapability) as exc:
        raise ExamOptimizerError(str(exc)) from exc
    return PolicyComparisonView.from_result(
        result,
        source_fingerprint=snapshot.source_fingerprint,
        grade_model=disclosure,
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
    stored_model_json: Mapping[str, object] | None = None,
    stored_disclosure: Mapping[str, object] | None = None,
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
    model, disclosure, _personalized = resolve_grade_model_choice(
        session_factory,
        user_id,
        personalized_model=personalized_model,
        stored_model_json=stored_model_json,
        stored_disclosure=stored_disclosure,
    )
    scenario = build_exam_scenario(settings, request)
    try:
        comparison = compare_policies(
            snapshot,
            scenario,
            ALL_POLICIES,
            options=options,
            grade_model=model,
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
        snapshot_card_count=snapshot.eligible_card_count,
        request_optimizer=request.optimizer,
        grade_model=disclosure,
    )
