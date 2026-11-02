"""Request/response schemas for sessions and their queue."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from .models import ReviewSession, SessionState


class ScopeSchema(BaseModel):
    deck_ids: list[UUID] = Field(default_factory=list)
    include_subdecks: bool = True
    tag: str | None = None
    group_id: UUID | None = None
    card_ids: list[UUID] = Field(default_factory=list)
    include_new: bool = True


class SessionSettingsSchema(BaseModel):
    category_order: Literal["learning_review_new", "learning_merged"] = (
        "learning_review_new"
    )
    within_category_order: Literal["priority_first", "due_first"] = "priority_first"
    randomization_mode: Literal["off", "within_band", "exploration"] = "within_band"
    exploration_percent: int = Field(default=10, ge=0, le=100)
    new_limit: int | None = Field(default=None, ge=0)
    review_limit: int | None = Field(default=None, ge=0)


class StartSessionSchema(BaseModel):
    scope: ScopeSchema = Field(default_factory=ScopeSchema)
    settings: SessionSettingsSchema = Field(default_factory=SessionSettingsSchema)
    seed: int | None = None
    mode: Literal["normal", "weighted", "filtered"] = "normal"
    target_count: int | None = Field(default=None, ge=0)
    weight_profile_id: UUID | None = None
    weights: dict[UUID, int] | None = None
    allow_ahead: bool = False
    start_ahead: bool = False
    ahead_horizon_days: int = Field(default=1, ge=1)
    ahead_target_count: int | None = Field(default=None, ge=0)
    include_new: bool = False


class AddAheadSchema(BaseModel):
    horizon_days: int = Field(default=1, ge=1)
    target_count: int | None = Field(default=None, ge=0)


class EndSessionSchema(BaseModel):
    reason: str = Field(default="manual", min_length=1, max_length=32)


class SessionSummaryOut(BaseModel):
    session_id: UUID
    mode: str
    status: str
    allow_ahead: bool
    seed: int
    target_count: int | None
    coverage: dict[str, Any]
    scope: dict[str, Any]
    settings: dict[str, Any]
    queue_as_of: datetime
    created_at: datetime
    updated_at: datetime
    ended_at: datetime | None
    ended_reason: str | None


class SessionCountsOut(BaseModel):
    planned: int
    reviewed: int
    skipped: int
    remaining: int


class SessionOptionOut(BaseModel):
    option_id: UUID
    text: str
    is_correct: bool


class SessionCardContentOut(BaseModel):
    card_definition_id: UUID
    note_id: UUID
    note_type: str
    template: str
    kind: str = "basic"
    answer_mode: str | None = None
    question: str
    answer: str
    options: list[SessionOptionOut]
    css: str = ""


class SessionItemOut(BaseModel):
    item_id: UUID
    card_id: UUID
    preset_id: UUID
    ordinal: int
    source_kind: str
    status: str
    priority: int
    state: int
    due: datetime
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None
    original_due: datetime
    content: SessionCardContentOut


class SessionStateOut(BaseModel):
    session: SessionSummaryOut
    counts: SessionCountsOut
    items: list[SessionItemOut]
    next_item_id: UUID | None


def session_to_summary(session: ReviewSession) -> SessionSummaryOut:
    return SessionSummaryOut(
        session_id=session.id,
        mode=session.mode,
        status=session.status,
        allow_ahead=session.allow_ahead,
        seed=session.seed,
        target_count=session.target_count,
        coverage=dict(session.coverage_json),
        scope=dict(session.scope_json),
        settings=dict(session.settings_json),
        queue_as_of=session.queue_as_of,
        created_at=session.created_at,
        updated_at=session.updated_at,
        ended_at=session.ended_at,
        ended_reason=session.ended_reason,
    )


def session_summary_out(state: SessionState) -> SessionSummaryOut:
    return session_to_summary(state.session)


def session_state_out(state: SessionState) -> SessionStateOut:
    return SessionStateOut(
        session=session_summary_out(state),
        counts=SessionCountsOut(
            planned=state.counts.planned,
            reviewed=state.counts.reviewed,
            skipped=state.counts.skipped,
            remaining=state.counts.remaining,
        ),
        items=[
            SessionItemOut(
                item_id=item.item.id,
                card_id=item.card.id,
                preset_id=item.card.preset_id,
                ordinal=item.item.ordinal,
                source_kind=item.item.source_kind,
                status=item.item.status,
                priority=item.priority,
                state=int(item.card.state),
                due=item.card.due,
                reps=item.card.reps,
                lapses=item.card.lapses,
                stability=item.card.stability,
                difficulty=item.card.difficulty,
                original_due=item.item.original_due,
                content=SessionCardContentOut(
                    card_definition_id=item.content.card_definition_id,
                    note_id=item.content.note_id,
                    note_type=item.content.note_type,
                    template=item.content.template,
                    kind=item.content.kind,
                    answer_mode=item.content.answer_mode,
                    question=item.content.question,
                    answer=item.content.answer,
                    css=item.content.css,
                    options=[
                        SessionOptionOut(
                            option_id=option.option_id,
                            text=option.text,
                            is_correct=option.is_correct,
                        )
                        for option in item.content.options
                    ],
                ),
            )
            for item in state.items
        ],
        next_item_id=state.next_item.item.id if state.next_item is not None else None,
    )
