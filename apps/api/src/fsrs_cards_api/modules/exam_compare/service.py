"""Application service for the read-only four-policy comparison."""

from __future__ import annotations

from datetime import datetime
from uuid import uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.exam_optimizer import (
    ExamOptimizerError,
    ExamPlanRequest,
    PolicyComparisonOptions,
    PolicyComparisonView,
    SnapshotScope,
    compare_for_user,
)
from fsrs_cards_api.infrastructure.exam_planning import SqlGradeModelRepository
from fsrs_cards_api.shared.errors import ApiError

from .schemas import CompareExamPoliciesSchema


class ExamCompareService:
    """Runs the optimizer's four-policy comparison without persisting anything."""

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        clock: Clock,
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock

    def compare(
        self,
        user_id: UserId,
        payload: CompareExamPoliciesSchema,
    ) -> PolicyComparisonView:
        now = self._clock.now_utc()
        request = _request(payload, now=now)
        options = PolicyComparisonOptions(
            evaluation_rollouts=payload.evaluation_rollouts,
            search_rollouts=payload.search_rollouts,
            search_seed=payload.search_seed,
            evaluation_seed=payload.evaluation_seed,
        )
        stored = None
        if payload.grade_model_artifact_id is not None:
            stored = SqlGradeModelRepository(self._session_factory).get(
                user_id, payload.grade_model_artifact_id
            )
            if stored is None:
                raise ApiError(
                    422,
                    "grade_model_unavailable",
                    "The selected grade model is not available for this profile.",
                )
        try:
            return compare_for_user(
                self._session_factory,
                user_id,
                request,
                now=now,
                policies=tuple(payload.policies),
                options=options,
                personalized_model=payload.personalized_model,
                stored_model_json=None if stored is None else stored.model,
                stored_disclosure=(
                    None if stored is None else stored.disclosure
                ),
            )
        except ExamOptimizerError as exc:
            raise ApiError(422, "comparison_invalid", str(exc)) from exc


def _request(
    payload: CompareExamPoliciesSchema,
    *,
    now: datetime,
) -> ExamPlanRequest:
    scope = payload.scope
    return ExamPlanRequest(
        scenario_id=payload.scenario_id or str(uuid4()),
        exam_at=payload.exam_at,
        plan_start_at=payload.plan_start_at or now,
        daily_attempt_cap=payload.daily_attempt_cap,
        daily_attempt_caps=payload.daily_attempt_caps,
        total_attempt_cap=payload.total_attempt_cap,
        allowed_study_dates=(
            None
            if payload.allowed_study_dates is None
            else tuple(payload.allowed_study_dates)
        ),
        blackout_dates=tuple(payload.blackout_dates),
        optimizer=payload.optimizer,
        grade_model_artifact_id=payload.grade_model_artifact_id,
        scope=SnapshotScope(
            preset_ids=tuple(scope.preset_ids),
            deck_ids=tuple(scope.deck_ids),
            card_ids=tuple(scope.card_ids),
            tags=tuple(scope.tags),
            include_new_cards=scope.include_new_cards,
            exclude_card_ids=tuple(scope.exclude_card_ids),
        ),
    )
