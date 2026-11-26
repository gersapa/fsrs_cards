"""Advisory exam-plan endpoints."""

from __future__ import annotations

import json
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, UploadFile, status
from sqlalchemy.exc import IntegrityError

from fsrs_cards_api.infrastructure.exam_optimizer import (
    GradeModelArtifactInvalid,
    GradeModelUnavailable,
    PolicyComparisonOptions,
    fit_observations_artifact,
)
from fsrs_cards_api.infrastructure.exam_planning import (
    GradeModelArtifactRecord,
    SqlGradeModelRepository,
)
from fsrs_cards_api.modules.exam_planning.models import (
    CreateExamPlanCommand,
    ExamPlanScopeCommand,
)
from fsrs_cards_api.modules.exam_planning.schemas import (
    CreateExamPlanFromPolicySchema,
    CreateExamPlanSchema,
    ExamPlanOut,
    GradeModelArtifactOut,
    RollingReplanSchema,
    exam_plan_out,
    grade_model_artifact_out,
)
from fsrs_cards_api.modules.exam_planning.service import ExamPlanService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep
from fsrs_cards_api.shared.errors import ApiError

router = APIRouter(prefix="/v1/exam-plans", tags=["exam-planning"])

MAX_GRADE_MODEL_ARTIFACT_BYTES = 32 * 1024 * 1024


def _service(context: ContextDep) -> ExamPlanService:
    return context.exam_plan_service


ServiceDep = Annotated[ExamPlanService, Depends(_service)]


def _grade_models(context: ContextDep) -> SqlGradeModelRepository:
    return SqlGradeModelRepository(context.session_factory)


def _require_local(context: ContextDep) -> None:
    if context.auth_mode != "local":
        raise ApiError(
            403,
            "local_only",
            "Loading calibration exports is available only in the local app.",
        )


@router.get("/grade-models", response_model=list[GradeModelArtifactOut])
def list_grade_models(
    user: LocalUserDep,
    context: ContextDep,
) -> list[GradeModelArtifactOut]:
    _require_local(context)
    return [
        grade_model_artifact_out(record)
        for record in _grade_models(context).list(user)
    ]


@router.get(
    "/grade-models/{artifact_id}",
    response_model=GradeModelArtifactOut,
)
def get_grade_model(
    artifact_id: UUID,
    user: LocalUserDep,
    context: ContextDep,
) -> GradeModelArtifactOut:
    _require_local(context)
    record = _grade_models(context).get(user, artifact_id)
    if record is None:
        raise ApiError(
            404,
            "grade_model_not_found",
            "The stored grade model was not found.",
        )
    return grade_model_artifact_out(record)


@router.post(
    "/grade-models",
    response_model=GradeModelArtifactOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_grade_model(
    user: LocalUserDep,
    context: ContextDep,
    file: Annotated[
        UploadFile,
        File(description="Calibration observations export"),
    ],
) -> GradeModelArtifactOut:
    _require_local(context)
    data = await file.read(MAX_GRADE_MODEL_ARTIFACT_BYTES + 1)
    if len(data) > MAX_GRADE_MODEL_ARTIFACT_BYTES:
        raise ApiError(
            413,
            "grade_model_artifact_too_large",
            "The calibration export is too large.",
        )
    try:
        payload = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ApiError(
            422,
            "grade_model_artifact_invalid",
            "The calibration export is not valid JSON.",
        ) from exc
    try:
        fitted = fit_observations_artifact(payload, user_id=user)
    except GradeModelUnavailable as exc:
        raise ApiError(
            422,
            "grade_model_unavailable",
            str(exc),
            details={"warnings": list(exc.warnings)},
        ) from exc
    except GradeModelArtifactInvalid as exc:
        raise ApiError(
            422,
            "grade_model_artifact_invalid",
            str(exc),
        ) from exc

    repository = _grade_models(context)
    existing = repository.get_by_hash(user, fitted.artifact_hash)
    if existing is not None:
        return grade_model_artifact_out(existing)
    record = GradeModelArtifactRecord(
        artifact_id=uuid4(),
        user_id=UUID(str(user)),
        model_id=fitted.model_id,
        model_version=fitted.model_version,
        source=fitted.source,
        label=fitted.label,
        artifact_hash=fitted.artifact_hash,
        personalized=fitted.personalized,
        sufficient=fitted.sufficient,
        total_observations=fitted.total_observations,
        test_observations=fitted.test_observations,
        model=fitted.model,
        disclosure=fitted.disclosure,
        export=fitted.export,
        created_at=context.clock.now_utc(),
    )
    try:
        repository.save(record)
    except IntegrityError:
        existing = repository.get_by_hash(user, fitted.artifact_hash)
        if existing is None:
            raise
        return grade_model_artifact_out(existing)
    return grade_model_artifact_out(record)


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
        grade_model_artifact_id=payload.grade_model_artifact_id,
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
