"""Session start, queue state, and lifecycle endpoints."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.ports import OptimizerReplanOptions
from fsrs_cards_api.modules.sessions.schemas import (
    AddAheadSchema,
    EndSessionSchema,
    OptimizerReplanOut,
    OptimizerReplanSchema,
    ReviewQueueSchema,
    ReviewStreamOut,
    SessionStateOut,
    SessionSummaryOut,
    StartSessionSchema,
    review_stream_out,
    session_state_out,
    session_to_summary,
)
from fsrs_cards_api.modules.sessions.service import SessionService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["sessions"])


def _service(context: ContextDep) -> SessionService:
    return context.session_service


ServiceDep = Annotated[SessionService, Depends(_service)]


@router.get("/review/queue", response_model=ReviewStreamOut)
def review_queue(
    user: LocalUserDep,
    service: ServiceDep,
    deck_id: UUID | None = None,
    include_new: bool = True,
    limit: Annotated[int | None, Query(ge=1, le=500)] = None,
) -> ReviewStreamOut:
    scope = SessionScope(
        deck_ids=(deck_id,) if deck_id is not None else (),
        include_new=include_new,
    )
    return review_stream_out(service.stream_queue(user, scope, limit=limit))


@router.post("/review/queue", response_model=ReviewStreamOut)
def review_queue_scoped(
    payload: ReviewQueueSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> ReviewStreamOut:
    """Read-only ad-hoc queue; never creates a session."""
    scope = SessionScope(
        deck_ids=tuple(payload.scope.deck_ids),
        include_subdecks=payload.scope.include_subdecks,
        tag=payload.scope.tag,
        group_id=payload.scope.group_id,
        card_ids=tuple(CardId(value) for value in payload.scope.card_ids),
        include_new=payload.scope.include_new,
        query=payload.scope.query,
        rsd=(
            payload.scope.rsd.to_condition()
            if payload.scope.rsd is not None
            else None
        ),
    )
    return review_stream_out(service.stream_queue(user, scope, mode=payload.mode))


@router.post(
    "/sessions",
    response_model=SessionStateOut,
    status_code=status.HTTP_201_CREATED,
)
def start_session(
    payload: StartSessionSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> SessionStateOut:
    # ADR 0016: a filtered set skips NEW cards unless the caller explicitly
    # includes them. A due-driven set keeps the scope's normal default (new
    # cards enter through the daily allowance).
    include_new = payload.scope.include_new
    if payload.filtered and "include_new" not in payload.scope.model_fields_set:
        include_new = False
    scope = SessionScope(
        deck_ids=tuple(payload.scope.deck_ids),
        include_subdecks=payload.scope.include_subdecks,
        tag=payload.scope.tag,
        group_id=payload.scope.group_id,
        card_ids=tuple(CardId(value) for value in payload.scope.card_ids),
        include_new=include_new,
        query=payload.scope.query,
        rsd=(
            payload.scope.rsd.to_condition()
            if payload.scope.rsd is not None
            else None
        ),
    )
    settings = SessionSettings(
        category_order=payload.settings.category_order,
        within_category_order=payload.settings.within_category_order,
        randomization_mode=payload.settings.randomization_mode,
        exploration_percent=payload.settings.exploration_percent,
        new_limit=payload.settings.new_limit,
        review_limit=payload.settings.review_limit,
    )
    state = service.start_session(
        user,
        StartSessionCommand(
            scope=scope,
            settings=settings,
            seed=payload.seed,
            filtered=payload.filtered,
            optimizer=bool(payload.optimizer),
            optimizer_plan_id=payload.optimizer_plan_id,
            target_count=payload.target_count,
            weight_profile_id=payload.weight_profile_id,
            weights=payload.weights,
            allow_ahead=payload.allow_ahead,
            start_ahead=payload.start_ahead,
            ahead_horizon_days=payload.ahead_horizon_days,
            ahead_target_count=payload.ahead_target_count,
        ),
    )
    return session_state_out(state)


@router.post("/sessions/{session_id}/ahead", response_model=SessionStateOut)
def add_ahead(
    session_id: UUID,
    payload: AddAheadSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> SessionStateOut:
    return session_state_out(
        service.add_ahead(
            user,
            session_id,
            horizon_days=payload.horizon_days,
            target_count=payload.target_count,
        )
    )


@router.get("/sessions/active", response_model=SessionStateOut | None)
def get_active_session(
    user: LocalUserDep,
    service: ServiceDep,
) -> SessionStateOut | None:
    state = service.get_active_state(user)
    return session_state_out(state) if state is not None else None


@router.get("/sessions", response_model=list[SessionSummaryOut])
def list_sessions(
    user: LocalUserDep,
    service: ServiceDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 20,
    deleted: Annotated[bool, Query()] = False,
) -> list[SessionSummaryOut]:
    return [
        session_to_summary(session)
        for session in service.list_sessions(
            user,
            limit=limit,
            deleted=deleted,
        )
    ]


@router.get("/sessions/{session_id}", response_model=SessionStateOut)
def get_session(
    session_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
    include_deleted: Annotated[bool, Query()] = False,
) -> SessionStateOut:
    return session_state_out(
        service.get_session_state(
            user,
            session_id,
            include_deleted=include_deleted,
        )
    )


@router.post("/sessions/{session_id}/end", response_model=SessionStateOut)
def end_session(
    session_id: UUID,
    payload: EndSessionSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> SessionStateOut:
    return session_state_out(
        service.end_session(user, session_id, reason=payload.reason)
    )


@router.post("/sessions/{session_id}/pause", response_model=SessionStateOut)
def pause_session(
    session_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> SessionStateOut:
    return session_state_out(service.pause_session(user, session_id))


@router.post("/sessions/{session_id}/resume", response_model=SessionStateOut)
def resume_session(
    session_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> SessionStateOut:
    return session_state_out(service.resume_session(user, session_id))


@router.post(
    "/sessions/{session_id}/optimizer-replan",
    response_model=OptimizerReplanOut,
)
def replan_optimizer_session(
    session_id: UUID,
    payload: OptimizerReplanSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> OptimizerReplanOut:
    result = service.replan_optimizer_session(
        user,
        session_id,
        options=OptimizerReplanOptions(
            evaluation_rollouts=payload.evaluation_rollouts,
            search_rollouts=payload.search_rollouts,
            search_seed=payload.search_seed,
            evaluation_seed=payload.evaluation_seed,
        ),
        expected_queue_revision=payload.expected_queue_revision,
    )
    return OptimizerReplanOut(
        outcome=result.outcome,
        reason=result.reason,
        session=session_state_out(result.state),
    )


@router.delete(
    "/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_session(
    session_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> Response:
    service.delete_session(user, session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/sessions/{session_id}/restore",
    status_code=status.HTTP_204_NO_CONTENT,
)
def restore_session(
    session_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> Response:
    service.restore_session(user, session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/sessions/{session_id}/purge",
    status_code=status.HTTP_204_NO_CONTENT,
)
def purge_session(
    session_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> Response:
    service.purge_session(user, session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/session-items/{item_id}/skip", response_model=SessionStateOut)
def skip_item(
    item_id: UUID,
    user: LocalUserDep,
    service: ServiceDep,
) -> SessionStateOut:
    return session_state_out(service.skip_item(user, item_id))
