"""Exam planning endpoints."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from fsrs_core.kernel.ids import CardId, PresetId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.planning.models import (
    CreatePlanCommand,
    PlanScopeCommand,
)
from fsrs_cards_api.modules.planning.schemas import (
    CreatePlanSchema,
    PlanOut,
    PlanVersionOut,
    PlanWindowOut,
    PlanWindowSchema,
    StaleResolutionSchema,
    plan_out,
    plan_result_out,
)
from fsrs_cards_api.modules.planning.service import PlanningService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["planning"])


def _service(context: ContextDep) -> PlanningService:
    return context.planning_service


ServiceDep = Annotated[PlanningService, Depends(_service)]


@router.post("/plans", response_model=PlanOut, status_code=status.HTTP_201_CREATED)
def create_plan(
    payload: CreatePlanSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> PlanOut:
    scope = PlanScopeCommand(
        preset_ids=tuple(PresetId(value) for value in payload.scope.preset_ids),
        card_ids=tuple(CardId(value) for value in payload.scope.card_ids),
        tags=tuple(payload.scope.tags),
        include_new_cards=payload.scope.include_new_cards,
        exclude_card_ids=tuple(
            CardId(value) for value in payload.scope.exclude_card_ids
        ),
        deck_ids=tuple(payload.scope.deck_ids),
        include_subdecks=payload.scope.include_subdecks,
    )
    result = service.create_plan(
        user,
        CreatePlanCommand(
            target_at=payload.target_at,
            target_timezone=payload.target_timezone,
            start_day=(
                StudyDay(payload.start_day)
                if payload.start_day is not None
                else None
            ),
            available_days=payload.available_days,
            target_retention=payload.target_retention,
            include_target_day=payload.include_target_day,
            time_per_day_minutes=payload.time_per_day_minutes,
            max_reviews_per_day=payload.max_reviews_per_day,
            scope=scope,
            blackout_before_target_days=payload.blackout_before_target_days,
            session_time_local=payload.session_time_local,
            allow_second_pass=payload.allow_second_pass,
            label=payload.label,
        ),
    )
    metadata = service.get_meta(user, result.plan.plan_id)
    return plan_result_out(result, metadata)


@router.post("/plans/window", response_model=PlanWindowOut)
def resolve_plan_window(
    payload: PlanWindowSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> PlanWindowOut:
    start_day, available_days, target_day = service.resolve_window(
        user,
        target_at=payload.target_at,
        start_day=(
            StudyDay(payload.start_day)
            if payload.start_day is not None
            else None
        ),
        available_days=payload.available_days,
        include_target_day=payload.include_target_day,
    )
    return PlanWindowOut(
        target_day=target_day.value,
        start_day=start_day.value,
        available_days=available_days,
    )


@router.get("/plans/latest", response_model=PlanOut | None)
def latest_plan(user: LocalUserDep, service: ServiceDep) -> PlanOut | None:
    bundle = service.latest_bundle(user)
    if bundle is None:
        return None
    plan, summary, metadata = bundle
    return plan_out(plan, summary, metadata)


@router.get("/plans", response_model=list[PlanVersionOut])
def list_plan_versions(
    user: LocalUserDep,
    service: ServiceDep,
) -> list[PlanVersionOut]:
    from fsrs_cards_api.infrastructure.planning.serialization import (
        capacity_to_dict,
        forecast_to_dict,
    )
    from fsrs_cards_api.modules.planning.schemas import CapacityOut, ForecastOut

    return [
        PlanVersionOut(
            plan_id=version.plan_id,
            version=version.version,
            reason=version.reason.value,
            created_at=version.created_at,
            forecast=ForecastOut(**forecast_to_dict(version.forecast)),
            capacity=CapacityOut(**capacity_to_dict(version.capacity)),
            total_reviews=version.total_reviews,
        )
        for version in service.list_versions(user)
    ]


@router.get("/plans/{plan_id}", response_model=PlanOut)
def get_plan(
    plan_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> PlanOut:
    bundle = service.get_bundle(user, plan_id)
    if bundle is None:
        from exam_revision.domain.errors import PlanNotFound

        raise PlanNotFound(str(plan_id))
    plan, summary, metadata = bundle
    return plan_out(plan, summary, metadata)


@router.post("/plans/{plan_id}/replan", response_model=PlanOut)
def replan(
    plan_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> PlanOut:
    result = service.replan(user, plan_id)
    metadata = service.get_meta(user, result.plan.plan_id)
    return plan_result_out(result, metadata)


@router.post("/plans/{plan_id}/stale-resolution", response_model=PlanOut)
def resolve_stale(
    plan_id: UUID,
    payload: StaleResolutionSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> PlanOut:
    result = service.resolve_stale(
        user,
        plan_id,
        resolution=payload.resolution,
    )
    if result is not None:
        metadata = service.get_meta(user, result.plan.plan_id)
        return plan_result_out(result, metadata)
    bundle = service.get_bundle(user, plan_id)
    if bundle is None:
        from exam_revision.domain.errors import PlanNotFound

        raise PlanNotFound(str(plan_id))
    plan, summary, metadata = bundle
    return plan_out(plan, summary, metadata)
