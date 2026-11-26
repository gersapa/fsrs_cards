"""Request/response schemas for sessions and their queue."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from fsrs_cards_api.modules.content.importance import INT_TO_TIER
from fsrs_cards_api.modules.content.models import CardContent, TemplateSegment
from fsrs_cards_api.modules.content.schemas import (
    ImportanceTier,
    RsdScopeSchema,
)

from .errors import InvalidSessionSettings
from .models import (
    ReviewSession,
    ReviewStream,
    SessionState,
    optimizer_budget,
    optimizer_queue_metadata,
)


class ScopeSchema(BaseModel):
    deck_ids: list[UUID] = Field(default_factory=list)
    include_subdecks: bool = True
    tag: str | None = None
    group_id: UUID | None = None
    card_ids: list[UUID] = Field(default_factory=list)
    include_new: bool = True
    # Browser search grammar; a parent ``tag:`` also matches descendants.
    query: str | None = Field(default=None, max_length=500)
    # Derived RSD scope beside the query; never part of the grammar.
    rsd: RsdScopeSchema | None = None


class SessionSettingsSchema(BaseModel):
    category_order: Literal["learning_review_new", "learning_merged"] = (
        "learning_review_new"
    )
    within_category_order: Literal["importance_first", "due_first"] = (
        "importance_first"
    )
    randomization_mode: Literal["off", "within_band", "exploration"] = "within_band"
    exploration_percent: int = Field(default=10, ge=0, le=100)
    new_limit: int | None = Field(default=None, ge=0)
    review_limit: int | None = Field(default=None, ge=0)


class StartSessionSchema(BaseModel):
    """A composable set: scope × weights × ahead × target.

    ``filtered`` selects every matching card instead of only due cards.
    ``weights``/``weight_profile_id`` request a weighted allocation, and
    ``target_count`` bounds the set (and is required for a weighted set).
    """

    scope: ScopeSchema = Field(default_factory=ScopeSchema)
    settings: SessionSettingsSchema = Field(default_factory=SessionSettingsSchema)
    seed: int | None = None
    filtered: bool = False
    optimizer: bool | None = None
    optimizer_plan_id: UUID | None = None
    target_count: int | None = Field(default=None, ge=0)
    weight_profile_id: UUID | None = None
    weights: dict[UUID, int] | None = None
    allow_ahead: bool = False
    start_ahead: bool = False
    ahead_horizon_days: int = Field(default=1, ge=1)
    ahead_target_count: int | None = Field(default=None, ge=0)


class ReviewQueueSchema(BaseModel):
    """A scoped, read-only ad-hoc review queue."""

    scope: ScopeSchema = Field(default_factory=ScopeSchema)
    mode: Literal["standard", "forced", "cram"] = "standard"


class AddAheadSchema(BaseModel):
    horizon_days: int = Field(default=1, ge=1)
    target_count: int | None = Field(default=None, ge=0)


class EndSessionSchema(BaseModel):
    reason: str = Field(default="manual", min_length=1, max_length=32)


class OptimizerSessionBudgetOut(BaseModel):
    """The typed attempt budget an optimizer session enforces."""

    plan_id: UUID | None
    study_day: str
    attempt_cap: int
    attempts_used: int
    remaining: int
    queue_plan_id: UUID | None = None
    queue_plan_created_at: datetime | None = None
    queue_revision: int = 0
    attempts_since_replan: int = 0


class OptimizerReplanSchema(BaseModel):
    """Bounded compute options for one in-place queue refresh (ADR 0195)."""

    evaluation_rollouts: int = Field(default=10, ge=1, le=100)
    search_rollouts: int = Field(default=1, ge=1, le=10)
    search_seed: int | None = Field(default=None, ge=0)
    evaluation_seed: int = Field(default=0, ge=0)
    expected_queue_revision: int | None = Field(default=None, ge=0)


class OptimizerReplanOut(BaseModel):
    outcome: Literal["replanned", "unchanged"]
    reason: str | None
    session: SessionStateOut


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
    # Typed mirror of ``settings["optimizer"]``; ``None`` for every other mode.
    optimizer_budget: OptimizerSessionBudgetOut | None = None
    queue_as_of: datetime
    created_at: datetime
    updated_at: datetime
    ended_at: datetime | None
    ended_reason: str | None
    deleted_at: datetime | None = None


class SessionCountsOut(BaseModel):
    planned: int
    reviewed: int
    skipped: int
    remaining: int


class SessionOptionOut(BaseModel):
    option_id: UUID
    text: str
    # Correctness is revealed only after the presentation is answered; the
    # session payload must not leak it while the card is being served.
    is_correct: bool | None = None


class TemplateSegmentOut(BaseModel):
    """A rendered template run or a marker the client fills in.

    ``choices`` and ``correct_answers`` are virtual markers; ``text`` runs are
    the template text with field tokens already substituted.
    """

    kind: Literal["text", "choices", "correct_answers", "hint", "type"]
    text: str = ""
    modifiers: list[str] = []


class OcclusionShapeOut(BaseModel):
    shape_id: str
    group_id: str
    kind: str
    points: list[tuple[float, float]]
    text: str | None = None
    angle: float = 0.0
    fill: str | None = None
    font_size: float | None = None


class SessionOcclusionOut(BaseModel):
    """The image and mask geometry an Image Occlusion card renders."""

    image: str
    media_id: str
    image_alt: str = ""
    mode: str
    target_group: str
    shapes: list[OcclusionShapeOut]
    header: str = ""
    back_extra: str = ""
    mask_color: str = "#ffeba2"
    mask_opacity: float = 1.0


class SessionCardContentOut(BaseModel):
    card_definition_id: UUID
    note_id: UUID
    note_type: str
    note_type_name: str
    template: str
    template_name: str
    kind: str = "basic"
    answer_mode: str | None = None
    typed_answer: str | None = None
    allows_multiple_correct: bool = False
    multiple_correct_answers: bool = False
    question: str
    answer: str
    options: list[SessionOptionOut]
    css: str = ""
    front_segments: list[TemplateSegmentOut] = []
    answer_segments: list[TemplateSegmentOut] = []
    occlusion: SessionOcclusionOut | None = None


class SessionItemOut(BaseModel):
    item_id: UUID
    card_id: UUID
    preset_id: UUID
    ordinal: int
    source_kind: str
    status: str
    importance_tier: ImportanceTier
    importance_value: float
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


class ReviewStreamCountsOut(BaseModel):
    learning: int
    review: int
    new: int
    total: int


class ReviewStreamItemOut(BaseModel):
    card_id: UUID
    preset_id: UUID
    category: Literal["learning", "review", "new"]
    importance_tier: ImportanceTier
    importance_value: float
    state: int
    due: datetime
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None
    content: SessionCardContentOut


class ReviewStreamOut(BaseModel):
    as_of: datetime
    counts: ReviewStreamCountsOut
    items: list[ReviewStreamItemOut]


def _segment_out(segment: TemplateSegment) -> TemplateSegmentOut:
    kind: Literal["text", "choices", "correct_answers", "hint", "type"]
    if segment.kind == "choices":
        kind = "choices"
    elif segment.kind == "correct_answers":
        kind = "correct_answers"
    elif segment.kind == "hint":
        kind = "hint"
    elif segment.kind == "type":
        kind = "type"
    else:
        kind = "text"
    return TemplateSegmentOut(
        kind=kind,
        text=segment.text,
        modifiers=list(segment.modifiers),
    )


def card_content_out(content: CardContent) -> SessionCardContentOut:
    return SessionCardContentOut(
        card_definition_id=content.card_definition_id,
        note_id=content.note_id,
        note_type=content.note_type,
        note_type_name=content.note_type_name,
        template=content.template,
        template_name=content.template_name,
        kind=content.kind,
        answer_mode=content.answer_mode,
        typed_answer=content.typed_answer,
        allows_multiple_correct=content.allows_multiple_correct,
        multiple_correct_answers=content.multiple_correct_answers,
        question=content.question,
        # Multiple Choice renders its back from the template segments. The
        # blank answer keeps normal-mode correctness out of the bulk payload;
        # free-recall cards carry their self-graded key in the segments, like a
        # Basic answer.
        answer="" if content.kind == "multiple_choice" else content.answer,
        options=[
            SessionOptionOut(
                option_id=option.option_id,
                text=option.text,
                is_correct=None,
            )
            for option in content.options
        ],
        css=content.css,
        front_segments=[
            _segment_out(segment) for segment in content.front_segments
        ],
        answer_segments=[
            _segment_out(segment) for segment in content.answer_segments
        ],
        occlusion=(
            SessionOcclusionOut(
                image=content.occlusion.image,
                media_id=content.occlusion.media_id,
                image_alt=content.occlusion.image_alt,
                mode=content.occlusion.mode,
                target_group=content.occlusion.target_group,
                shapes=[
                    OcclusionShapeOut(
                        shape_id=shape.shape_id,
                        group_id=shape.group_id,
                        kind=shape.kind,
                        points=list(shape.points),
                        text=shape.text,
                        angle=shape.angle,
                        fill=shape.fill,
                        font_size=shape.font_size,
                    )
                    for shape in content.occlusion.shapes
                ],
                header=content.occlusion.header,
                back_extra=content.occlusion.back_extra,
                mask_color=content.occlusion.mask_color,
                mask_opacity=content.occlusion.mask_opacity,
            )
            if content.occlusion is not None
            else None
        ),
    )


def optimizer_budget_out(
    session: ReviewSession,
) -> OptimizerSessionBudgetOut | None:
    """Read the stored optimizer budget; malformed metadata stays untyped."""
    if session.mode != "optimizer":
        return None
    raw = session.settings_json.get("optimizer")
    if not isinstance(raw, dict):
        return None
    try:
        budget = optimizer_budget(session)
    except InvalidSessionSettings:
        return None
    if budget is None:
        return None
    try:
        attempts_used = int(raw.get("attempts_used", 0))
    except (TypeError, ValueError):
        attempts_used = 0
    try:
        queue = optimizer_queue_metadata(session)
    except InvalidSessionSettings:
        queue = None
    attempts_base = 0 if queue is None else queue.attempts_base
    return OptimizerSessionBudgetOut(
        plan_id=budget.plan_id,
        study_day=budget.study_day.value.isoformat(),
        attempt_cap=budget.attempt_cap,
        attempts_used=attempts_used,
        remaining=max(0, budget.attempt_cap - attempts_used),
        queue_plan_id=None if queue is None else queue.plan_id,
        queue_plan_created_at=None if queue is None else queue.created_at,
        queue_revision=0 if queue is None else queue.revision,
        attempts_since_replan=max(0, attempts_used - attempts_base),
    )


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
        optimizer_budget=optimizer_budget_out(session),
        queue_as_of=session.queue_as_of,
        created_at=session.created_at,
        updated_at=session.updated_at,
        ended_at=session.ended_at,
        ended_reason=session.ended_reason,
        deleted_at=session.deleted_at,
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
                importance_tier=INT_TO_TIER[item.importance_tier],
                importance_value=item.importance_value / 10.0,
                state=int(item.card.state),
                due=item.card.due,
                reps=item.card.reps,
                lapses=item.card.lapses,
                stability=item.card.stability,
                difficulty=item.card.difficulty,
                original_due=item.item.original_due,
                content=card_content_out(item.content),
            )
            for item in state.items
        ],
        next_item_id=state.next_item.item.id if state.next_item is not None else None,
    )


def review_stream_out(stream: ReviewStream) -> ReviewStreamOut:
    return ReviewStreamOut(
        as_of=stream.as_of,
        counts=ReviewStreamCountsOut(
            learning=stream.counts.learning,
            review=stream.counts.review,
            new=stream.counts.new,
            total=stream.counts.total,
        ),
        items=[
            ReviewStreamItemOut(
                card_id=item.card.id,
                preset_id=item.card.preset_id,
                category=item.category,
                importance_tier=INT_TO_TIER[item.importance_tier],
                importance_value=item.importance_value / 10.0,
                state=int(item.card.state),
                due=item.card.due,
                reps=item.card.reps,
                lapses=item.card.lapses,
                stability=item.card.stability,
                difficulty=item.card.difficulty,
                content=card_content_out(item.content),
            )
            for item in stream.items
        ],
    )
