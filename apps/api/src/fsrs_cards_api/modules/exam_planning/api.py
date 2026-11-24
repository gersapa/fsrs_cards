"""Advisory exam-plan endpoints."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status

from fsrs_cards_api.infrastructure.exam_optimizer import PolicyComparisonOptions
from fsrs_cards_api.modules.exam_planning.models import (
    CreateExamPlanCommand,
    ExamPlanScopeCommand,
)
from fsrs_cards_api.modules.exam_planning.schemas import (
    CreateExamPlanFromPolicySchema,
    CreateExamPlanSchema,
    ExamPlanOut,
    RollingReplanSchema,
    exam_plan_out,
)
from fsrs_cards_api.modules.exam_planning.service import ExamPlanService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1/exam-plans", tags=["exam-planning"])


def _service(context: ContextDep) -> ExamPlanService:
    return context.exam_plan_service


ServiceDep = Annotated[ExamPlanService, Depends(_service)]


def _command(
    payload: CreateExamPlanSchema,
    *,
    policy: str | None = None,
) -> CreateExamPlanCommand:
    return CreateExamPlanCommand(
        exam_at=payload.exam_at,
        plan_start_at=payload.plan_start_at,
        scenario_id=payload.scenario_id,
        daily_attempt_cap=payload.daily_attempt_cap,
        total_attempt_cap=payload.total_attempt_cap,
        daily_attempt_caps=payload.daily_attempt_caps,
        allowed_study_dates=(
            None
            if payload.allowed_study_dates is None
            else tuple(payload.allowed_study_dates)
        ),
        blackout_dates=tuple(payload.blackout_dates),
        optimizer=payload.optimizer,
        scope=ExamPlanScopeCommand(
            preset_ids=tuple(payload.scope.preset_ids),
            deck_ids=tuple(payload.scope.deck_ids),
            card_ids=tuple(payload.scope.card_ids),
            tags=tuple(payload.scope.tags),
            include_new_cards=payload.scope.include_new_cards,
            exclude_card_ids=tuple(payload.scope.exclude_card_ids),
        ),
        policy=policy,
        personalized_model=payload.personalized_model,
    )


@router.post("", response_model=ExamPlanOut, status_code=status.HTTP_201_CREATED)
def create_exam_plan(
    payload: CreateExamPlanSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> ExamPlanOut:
    return exam_plan_out(service.create(user, _command(payload)))


@router.post(
    "/from-policy",
    response_model=ExamPlanOut,
    status_code=status.HTTP_201_CREATED,
)
def create_exam_plan_from_policy(
    payload: CreateExamPlanFromPolicySchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> ExamPlanOut:
    options = PolicyComparisonOptions(
        evaluation_rollouts=payload.evaluation_rollouts,
        search_rollouts=payload.search_rollouts,
        search_seed=payload.search_seed,
        evaluation_seed=payload.evaluation_seed,
    )
    return exam_plan_out(
        service.create_from_policy(
            user,
            _command(payload, policy=payload.policy),
            options=options,
        )
    )


@router.get("/latest", response_model=ExamPlanOut | None)
def latest_exam_plan(
    user: LocalUserDep,
    service: ServiceDep,
) -> ExamPlanOut | None:
    record = service.latest(user)
    if record is None:
        return None
    advisory = service.advisory(user, record)
    return exam_plan_out(
        record,
        stale=advisory.stale,
        stale_reason="snapshot_changed" if advisory.stale else None,
        next_action=advisory.next_action,
        advisory_reason=advisory.reason,
        budget=advisory.budget,
    )


@router.get("/{plan_id}", response_model=ExamPlanOut)
def get_exam_plan(
    plan_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> ExamPlanOut:
    record = service.get(user, plan_id)
    advisory = service.advisory(user, record)
    return exam_plan_out(
        record,
        stale=advisory.stale,
        stale_reason="snapshot_changed" if advisory.stale else None,
        next_action=advisory.next_action,
        advisory_reason=advisory.reason,
        budget=advisory.budget,
    )


@router.post(
    "/{plan_id}/replan",
    response_model=ExamPlanOut,
    status_code=status.HTTP_201_CREATED,
)
def replan_exam_plan(
    plan_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> ExamPlanOut:
    return exam_plan_out(service.replan(user, plan_id))


@router.post(
    "/{plan_id}/rolling-replan",
    response_model=ExamPlanOut,
    status_code=status.HTTP_201_CREATED,
)
def rolling_replan_exam_plan(
    plan_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
    payload: RollingReplanSchema | None = None,
) -> ExamPlanOut:
    options = (
        None
        if payload is None
        else PolicyComparisonOptions(
            evaluation_rollouts=payload.evaluation_rollouts,
            search_rollouts=payload.search_rollouts,
            search_seed=payload.search_seed,
            evaluation_seed=payload.evaluation_seed,
        )
    )
    return exam_plan_out(
        service.rolling_replan(user, plan_id, options=options)
    )
