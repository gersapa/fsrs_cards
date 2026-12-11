"""Request/response schemas for reviews and statistics."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from fsrs_core.domain.dto import (
    ReviewPreview,
    ReviewResult,
    StatsSummary,
)
from fsrs_core.domain.review_log import ReviewLog
from pydantic import BaseModel, Field, model_validator

from fsrs_cards_api.modules.content.models import PresetRescheduleScope
from fsrs_cards_api.modules.content.schemas import (
    CardBurialOut,
    CardFlagOut,
    CardImportanceOut,
    CardRetentionOut,
    CardSuspensionOut,
)
from fsrs_cards_api.modules.reviews.models import (
    CardStats,
    CramSubmission,
    CurveMode,
    CurveRange,
    ForgettingCurve,
    HistoryRescheduleItem,
    NextReviewRow,
    PresentationView,
    PresetRescheduleReport,
    ReviewHistoryRow,
    ReviewUndo,
    StatsReport,
)
from fsrs_cards_api.modules.reviews.reschedule_progress import (
    RescheduleProgressSnapshot,
)
from fsrs_cards_api.modules.sessions.models import SessionState
from fsrs_cards_api.modules.sessions.schemas import (
    SessionCountsOut,
    SessionItemOut,
    SessionStateOut,
    SessionSummaryOut,
    session_item_out,
    session_state_out,
    session_summary_out,
)


class SubmitReviewSchema(BaseModel):
    session_id: UUID | None = None
    card_id: UUID
    rating: int = Field(ge=1, le=4)
    expected_version: int | None = Field(default=None, ge=0)
    duration_ms: int | None = Field(default=None, ge=0)
    review_log_id: UUID | None = None
    presentation_id: UUID | None = None
    bypass_limits: bool = False

    @model_validator(mode="after")
    def _bypass_requires_sessionless(self) -> SubmitReviewSchema:
        if self.bypass_limits and self.session_id is not None:
            raise ValueError("bypass_limits requires a sessionless review")
        return self


class ServePresentationSchema(BaseModel):
    card_id: UUID
    session_id: UUID | None = None


class AnswerPresentationSchema(BaseModel):
    # The list is the current form; the single ID is kept for older callers.
    selected_option_ids: list[UUID] = Field(default_factory=list)
    selected_option_id: UUID | None = None


class PresentationOptionOut(BaseModel):
    option_id: UUID
    text: str
    display_position: int
    is_correct: bool | None
    selected: bool = False


class PresentationOut(BaseModel):
    presentation_id: UUID
    card_id: UUID
    note_id: UUID
    question: str
    options: list[PresentationOptionOut]
    selected_option_id: UUID | None
    selected_option_ids: list[UUID] = Field(default_factory=list)
    is_correct: bool | None
    served_at: datetime
    answered_at: datetime | None
    review_log_id: UUID | None


class ReviewLogOut(BaseModel):
    log_id: UUID
    card_id: UUID
    preset_id: UUID
    preset_version: int
    sequence: int
    rating: int
    review_time: datetime
    study_day: date
    state_before: int
    step_before: int | None
    state_after: int
    step_after: int | None
    scheduled_interval_days: int
    scheduled_interval_seconds: int
    duration_ms: int | None
    elapsed_study_days: int
    elapsed_engine_days: int
    effective_desired_retention: float = Field(
        description=(
            "Desired retention in effect when the review was graded, stored on "
            "the log so later setting changes never rewrite history."
        ),
    )
    retention_source: str = Field(
        description="Where that retention came from: card, deck, or preset.",
    )


class ReviewHistoryRowOut(ReviewLogOut):
    """One card-history row with the cumulative facts the dialog displays."""

    reps: int
    lapses: int
    postponements: int
    previous_scheduled_interval_seconds: int | None = Field(
        description=(
            "Seconds of the interval the previous review scheduled for this "
            "repetition. Null when no previous scheduled interval owns the "
            "due date: the card's first repetition, or the first repetition "
            "after a reset."
        ),
    )
    retrievability: float | None
    stability_after: float
    difficulty_after: float
    utc_offset_minutes: int
    review_type: str


class CardFrameOut(BaseModel):
    """The card's content and study frame, shown above the history table."""

    added_day: date = Field(description="Study day the note was added.")
    edited_day: date = Field(description="Study day the note was last edited.")
    first_review_day: date | None = Field(
        description="Study day of the first review; null when never reviewed.",
    )
    last_review_day: date | None = Field(
        description="Study day of the most recent review; null when never reviewed.",
    )


class NextReviewOut(BaseModel):
    """The card's current schedule, rendered as the history dialog's Next row."""

    card_id: UUID
    state: int
    due: datetime
    last_review: datetime | None
    reps: int = Field(
        description="Number of the upcoming repetition (card.reps + 1).",
    )
    lapses: int
    stability: float | None
    difficulty: float | None
    scheduled_interval_seconds: int | None = Field(
        description=(
            "Seconds of the interval scheduled by the most recent review; "
            "null for a card that has never been reviewed."
        ),
    )
    postponements: int
    retrievability: float | None
    review_type: str
    utc_offset_minutes: int | None
    frame: CardFrameOut | None = Field(
        description=(
            "Added, edited, first review, and last review study days for the "
            "history header; null when the card projection is unavailable."
        ),
    )


class ForgettingCurvePointOut(BaseModel):
    """One sampled recall estimate, with the state that produced it."""

    at: datetime
    retrievability: float = Field(
        ge=0,
        le=1,
        description=(
            "Estimated probability of recall at ``at``. At a review instant "
            "this is the post-grading value (1.0); the pre-grading estimate is "
            "on the matching reviews entry as ``retrievability_before``."
        ),
    )
    stability: float = Field(
        description="Stability written by the review that opened this segment.",
    )
    difficulty: float = Field(
        description="Difficulty written by the review that opened this segment.",
    )
    elapsed_seconds: int = Field(
        ge=0,
        description="Raw wall-clock seconds since that review.",
    )
    segment: int = Field(
        ge=0,
        description="Zero-based review index; a reset starts a new segment.",
    )
    phase: Literal["past", "future"] = Field(
        description="Past is solid; future is the dashed forecast after now.",
    )
    utc_offset_minutes: int = Field(
        description="Offset stored with the review that opened this segment.",
    )


class ForgettingCurveReviewOut(BaseModel):
    """A review instant inside the curve's domain."""

    sequence: int = Field(ge=0)
    review_time: datetime
    rating: int
    retrievability_before: float | None = Field(
        description=(
            "Pre-grading retrievability (the history table's Ret); null on the "
            "first review and on the first review after a reset."
        ),
    )
    stability_after: float
    difficulty_after: float
    utc_offset_minutes: int


class ForgettingCurveOut(BaseModel):
    """A read-only forgetting-curve projection for one card."""

    card_id: UUID
    range: CurveRange
    mode: CurveMode
    now: datetime
    domain_start: datetime | None
    domain_end: datetime | None
    forecast_end: datetime | None
    due: datetime | None
    points: list[ForgettingCurvePointOut]
    reviews: list[ForgettingCurveReviewOut]
    truncated: bool = Field(
        description="True when the point or review budget dropped samples.",
    )


class ReviewCardOut(BaseModel):
    card_id: UUID
    state: int
    due: datetime
    version: int
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None


class SessionDeltaOut(BaseModel):
    """The post-grade queue delta: session header, counts, next item."""

    session: SessionSummaryOut
    counts: SessionCountsOut
    next_item: SessionItemOut | None


class SubmitReviewOut(BaseModel):
    review: ReviewLogOut
    card: ReviewCardOut
    session: SessionStateOut | None
    delta: SessionDeltaOut | None = None


class UndoReviewOut(BaseModel):
    log_id: UUID
    card: ReviewCardOut
    session: SessionStateOut | None


class PreviewOutcomeOut(BaseModel):
    rating: int
    state_after: int
    step_after: int | None
    due: datetime
    interval_days: int
    interval_seconds: int
    stability_after: float
    difficulty_after: float


class PreviewOut(BaseModel):
    card_id: UUID
    effective_desired_retention: float
    retention_source: str
    retrievability: float
    outcomes: list[PreviewOutcomeOut]


class CramGradeSchema(BaseModel):
    card_id: UUID
    rating: int = Field(ge=1, le=4)
    duration_ms: int | None = Field(default=None, ge=0)
    presentation_id: UUID | None = None
    review_log_id: UUID | None = None


class CramGradeOut(BaseModel):
    scheduled: bool
    review: ReviewLogOut | None
    card: ReviewCardOut
    preview: PreviewOutcomeOut | None


class RetentionOut(BaseModel):
    from_day: date
    to_day: date
    include_learning: bool
    again: int
    hard: int
    good: int
    easy: int
    total: int
    retention: float | None


class WorkloadDayOut(BaseModel):
    study_day: date
    reviews: int
    duration_ms: int


class ForecastDayOut(BaseModel):
    study_day: date
    due_count: int


class WorkloadOut(BaseModel):
    days: list[WorkloadDayOut]
    forecast: list[ForecastDayOut]


class IntervalBinOut(BaseModel):
    low: int
    high: int
    count: int


class IntervalsOut(BaseModel):
    bins: list[IntervalBinOut]
    total: int


class LapsesOut(BaseModel):
    reviews: int
    lapses: int
    lapse_rate: float | None


class StatsSummaryOut(BaseModel):
    retention: RetentionOut
    workload: WorkloadOut
    intervals: IntervalsOut
    lapses: LapsesOut
    kind_breakdown: dict[str, int]


def review_log_out(log: ReviewLog) -> ReviewLogOut:
    return ReviewLogOut(
        log_id=log.id,
        card_id=log.card_id,
        preset_id=log.preset_id,
        preset_version=log.preset_version,
        sequence=log.sequence,
        rating=int(log.rating),
        review_time=log.review_time,
        study_day=log.study_day.value,
        state_before=int(log.state_before),
        step_before=log.step_before,
        state_after=int(log.state_after),
        step_after=log.step_after,
        scheduled_interval_days=log.scheduled_interval_days,
        scheduled_interval_seconds=log.scheduled_interval_seconds,
        duration_ms=log.duration_ms,
        elapsed_study_days=log.elapsed_study_days,
        elapsed_engine_days=log.elapsed_engine_days,
        effective_desired_retention=float(log.effective_desired_retention),
        retention_source=log.retention_source.value,
    )


def next_review_out(row: NextReviewRow) -> NextReviewOut:
    return NextReviewOut(
        card_id=row.card_id,
        state=row.state,
        due=row.due,
        last_review=row.last_review,
        reps=row.reps,
        lapses=row.lapses,
        stability=row.stability,
        difficulty=row.difficulty,
        scheduled_interval_seconds=row.scheduled_interval_seconds,
        postponements=row.postponements,
        retrievability=row.retrievability,
        review_type=row.review_type,
        utc_offset_minutes=row.utc_offset_minutes,
        frame=(
            None
            if row.frame is None
            else CardFrameOut(
                added_day=row.frame.added_day,
                edited_day=row.frame.edited_day,
                first_review_day=row.frame.first_review_day,
                last_review_day=row.frame.last_review_day,
            )
        ),
    )


def card_stats_out(stats: CardStats) -> CardStatsOut:
    return CardStatsOut(
        review_state_count=stats.review_state_count,
        correct_review_count=stats.correct_review_count,
        postponement_count=stats.postponement_count,
        measured_count=stats.measured_count,
        fastest_duration_ms=stats.fastest_duration_ms,
        slowest_duration_ms=stats.slowest_duration_ms,
        average_duration_ms=stats.average_duration_ms,
        total_duration_ms=stats.total_duration_ms,
        scheduled_interval_seconds=stats.scheduled_interval_seconds,
    )


def review_history_row_out(row: ReviewHistoryRow) -> ReviewHistoryRowOut:
    return ReviewHistoryRowOut(
        **review_log_out(row.log).model_dump(),
        reps=row.reps,
        lapses=row.lapses,
        postponements=row.postponements,
        previous_scheduled_interval_seconds=row.previous_scheduled_interval_seconds,
        retrievability=row.retrievability,
        stability_after=row.log.stability_after,
        difficulty_after=row.log.difficulty_after,
        utc_offset_minutes=row.log.utc_offset_minutes,
        review_type=row.review_type,
    )


def forgetting_curve_out(
    card_id: UUID,
    curve: ForgettingCurve,
) -> ForgettingCurveOut:
    return ForgettingCurveOut(
        card_id=card_id,
        range=curve.range,
        mode=curve.mode,
        now=curve.now,
        domain_start=curve.domain_start,
        domain_end=curve.domain_end,
        forecast_end=curve.forecast_end,
        due=curve.due,
        points=[
            ForgettingCurvePointOut(
                at=point.at,
                retrievability=point.retrievability,
                stability=point.stability,
                difficulty=point.difficulty,
                elapsed_seconds=point.elapsed_seconds,
                segment=point.segment,
                phase=point.phase,
                utc_offset_minutes=point.utc_offset_minutes,
            )
            for point in curve.points
        ],
        reviews=[
            ForgettingCurveReviewOut(
                sequence=review.sequence,
                review_time=review.review_time,
                rating=review.rating,
                retrievability_before=review.retrievability_before,
                stability_after=review.stability_after,
                difficulty_after=review.difficulty_after,
                utc_offset_minutes=review.utc_offset_minutes,
            )
            for review in curve.reviews
        ],
        truncated=curve.truncated,
    )


class HistoryRescheduleSchema(BaseModel):
    card_ids: list[UUID] = Field(min_length=1, max_length=500)


class HistoryRescheduleItemOut(BaseModel):
    card_id: UUID
    outcome: str
    old_due: datetime | None = None
    new_due: datetime | None = None
    old_stability: float | None = None
    new_stability: float | None = None
    old_difficulty: float | None = None
    new_difficulty: float | None = None
    message: str | None = None


class HistoryRescheduleOut(BaseModel):
    matched: int
    postponed: int
    advanced: int
    unchanged: int
    skipped: int
    failed: int
    items: list[HistoryRescheduleItemOut]


class PresetRescheduleCountsOut(BaseModel):
    active_review: int
    new: int
    learning: int
    suspended: int
    buried: int
    inactive: int
    review_scope: int
    total: int


class PresetReschedulePreviewOut(BaseModel):
    preset_id: UUID
    preset_version: int
    reschedule_on_change: bool
    counts: PresetRescheduleCountsOut


class PresetRescheduleSchema(BaseModel):
    progress_id: str = Field(
        min_length=8,
        max_length=64,
        pattern=r"^[A-Za-z0-9_-]+$",
    )
    expected_preset_version: int = Field(ge=0)


class PresetRescheduleProgressOut(BaseModel):
    phase: str
    total: int
    processed: int
    postponed: int
    advanced: int
    unchanged: int
    skipped: int
    failed: int
    done: bool
    cancel_requested: bool
    message: str | None = None


class PresetRescheduleReportOut(BaseModel):
    preset_id: UUID
    preset_version: int
    status: str
    reason: str | None = None
    eligible: int
    processed: int
    postponed: int
    advanced: int
    unchanged: int
    skipped: int
    failed: int
    message: str | None = None


def preset_reschedule_preview_out(
    scope: PresetRescheduleScope,
) -> PresetReschedulePreviewOut:
    counts = scope.counts
    return PresetReschedulePreviewOut(
        preset_id=scope.preset_id,
        preset_version=scope.preset_version,
        reschedule_on_change=scope.reschedule_on_change,
        counts=PresetRescheduleCountsOut(
            active_review=counts.active_review,
            new=counts.new,
            learning=counts.learning,
            suspended=counts.suspended,
            buried=counts.buried,
            inactive=counts.inactive,
            review_scope=counts.review_scope,
            total=counts.total,
        ),
    )


def preset_reschedule_progress_out(
    snapshot: RescheduleProgressSnapshot,
) -> PresetRescheduleProgressOut:
    return PresetRescheduleProgressOut(
        phase=snapshot.phase,
        total=snapshot.total,
        processed=snapshot.processed,
        postponed=snapshot.postponed,
        advanced=snapshot.advanced,
        unchanged=snapshot.unchanged,
        skipped=snapshot.skipped,
        failed=snapshot.failed,
        done=snapshot.done,
        cancel_requested=snapshot.cancel_requested,
        message=snapshot.message,
    )


def preset_reschedule_report_out(
    report: PresetRescheduleReport,
) -> PresetRescheduleReportOut:
    return PresetRescheduleReportOut(
        preset_id=report.preset_id,
        preset_version=report.preset_version,
        status=report.status,
        reason=report.reason,
        eligible=report.eligible,
        processed=report.processed,
        postponed=report.postponed,
        advanced=report.advanced,
        unchanged=report.unchanged,
        skipped=report.skipped,
        failed=report.failed,
        message=report.message,
    )


def history_reschedule_out(
    items: Sequence[HistoryRescheduleItem],
) -> HistoryRescheduleOut:
    outcomes = [item.outcome for item in items]
    return HistoryRescheduleOut(
        matched=len(items),
        postponed=outcomes.count("postponed"),
        advanced=outcomes.count("advanced"),
        unchanged=outcomes.count("unchanged"),
        skipped=outcomes.count("skipped"),
        failed=outcomes.count("failed"),
        items=[
            HistoryRescheduleItemOut(
                card_id=item.card_id,
                outcome=item.outcome,
                old_due=item.old_due,
                new_due=item.new_due,
                old_stability=item.old_stability,
                new_stability=item.new_stability,
                old_difficulty=item.old_difficulty,
                new_difficulty=item.new_difficulty,
                message=item.message,
            )
            for item in items
        ],
    )


def submit_review_out(
    result: ReviewResult,
    session_state: SessionState | None,
    *,
    include: str = "full",
) -> SubmitReviewOut:
    delta = None
    if include == "delta" and session_state is not None:
        next_item = session_state.next_item
        delta = SessionDeltaOut(
            session=session_summary_out(session_state),
            counts=SessionCountsOut(
                planned=session_state.counts.planned,
                reviewed=session_state.counts.reviewed,
                skipped=session_state.counts.skipped,
                remaining=session_state.counts.remaining,
            ),
            next_item=(
                session_item_out(next_item) if next_item is not None else None
            ),
        )
    return SubmitReviewOut(
        review=review_log_out(result.log),
        card=ReviewCardOut(
            card_id=result.card.id,
            state=int(result.card.state),
            due=result.card.due,
            version=result.card.version,
            reps=result.card.reps,
            lapses=result.card.lapses,
            stability=result.card.stability,
            difficulty=result.card.difficulty,
        ),
        session=(
            session_state_out(session_state)
            if include != "delta" and session_state is not None
            else None
        ),
        delta=delta,
    )


def cram_grade_out(submission: CramSubmission) -> CramGradeOut:
    card = submission.card
    return CramGradeOut(
        scheduled=submission.scheduled,
        review=(
            review_log_out(submission.result.log)
            if submission.result is not None
            else None
        ),
        card=ReviewCardOut(
            card_id=card.id,
            state=int(card.state),
            due=card.due,
            version=card.version,
            reps=card.reps,
            lapses=card.lapses,
            stability=card.stability,
            difficulty=card.difficulty,
        ),
        preview=(
            PreviewOutcomeOut(
                rating=submission.rating,
                state_after=int(submission.preview.state_after),
                step_after=submission.preview.step_after,
                due=submission.preview.due_raw,
                interval_days=submission.preview.interval_days,
                interval_seconds=submission.preview.interval_seconds,
                stability_after=submission.preview.stability_after,
                difficulty_after=submission.preview.difficulty_after,
            )
            if submission.preview is not None
            else None
        ),
    )


def undo_review_out(undo: ReviewUndo) -> UndoReviewOut:
    return UndoReviewOut(
        log_id=undo.log.id,
        card=ReviewCardOut(
            card_id=undo.card.id,
            state=int(undo.card.state),
            due=undo.card.due,
            version=undo.card.version,
            reps=undo.card.reps,
            lapses=undo.card.lapses,
            stability=undo.card.stability,
            difficulty=undo.card.difficulty,
        ),
        session=(
            session_state_out(undo.session) if undo.session is not None else None
        ),
    )


def preview_out(preview: ReviewPreview) -> PreviewOut:    return PreviewOut(
        card_id=preview.card_id,
        effective_desired_retention=preview.effective_desired_retention,
        retention_source=preview.retention_source.value,
        retrievability=preview.retrievability,
        outcomes=[
            PreviewOutcomeOut(
                rating=int(rating),
                state_after=int(outcome.state_after),
                step_after=outcome.step_after,
                due=outcome.due_raw,
                interval_days=outcome.interval_days,
                interval_seconds=outcome.interval_seconds,
                stability_after=outcome.stability_after,
                difficulty_after=outcome.difficulty_after,
            )
            for rating, outcome in sorted(
                preview.outcomes.items(),
                key=lambda item: int(item[0]),
            )
        ],
    )


def presentation_out(view: PresentationView) -> PresentationOut:
    return PresentationOut(
        presentation_id=view.presentation_id,
        card_id=view.card_id,
        note_id=view.note_id,
        question=view.question,
        options=[
            PresentationOptionOut(
                option_id=option.option_id,
                text=option.text,
                display_position=option.display_position,
                is_correct=option.is_correct,
                selected=option.selected,
            )
            for option in view.options
        ],
        selected_option_id=view.selected_option_id,
        selected_option_ids=list(view.selected_option_ids),
        is_correct=view.is_correct,
        served_at=view.served_at,
        answered_at=view.answered_at,
        review_log_id=view.review_log_id,
    )


def stats_summary_out(report: StatsReport) -> StatsSummaryOut:
    summary: StatsSummary = report.summary
    retention = summary.retention
    counts = retention.counts
    bins = [
        IntervalBinOut(low=low, high=high, count=count)
        for (low, high), count in sorted(summary.interval_distribution.bins.items())
    ]
    return StatsSummaryOut(
        retention=RetentionOut(
            from_day=retention.from_day.value,
            to_day=retention.to_day.value,
            include_learning=retention.include_learning,
            again=counts.again,
            hard=counts.hard,
            good=counts.good,
            easy=counts.easy,
            total=counts.total,
            retention=retention.retention,
        ),
        workload=WorkloadOut(
            days=[
                WorkloadDayOut(
                    study_day=day.study_day.value,
                    reviews=day.reviews,
                    duration_ms=day.duration_ms,
                )
                for day in summary.workload.days
            ],
            forecast=[
                ForecastDayOut(
                    study_day=day.study_day.value,
                    due_count=day.due_count,
                )
                for day in summary.workload.forecast
            ],
        ),
        intervals=IntervalsOut(
            bins=bins,
            total=summary.interval_distribution.total,
        ),
        lapses=LapsesOut(
            reviews=summary.lapses.reviews,
            lapses=summary.lapses.lapses,
            lapse_rate=summary.lapses.lapse_rate,
        ),
        kind_breakdown=dict(report.kind_breakdown),
    )


class CardStatsOut(BaseModel):
    """Per-card aggregates for the Review stats sidebar."""

    review_state_count: int = Field(
        description=(
            "Reviews graded from the review state. Learning and relearning "
            "attempts are excluded."
        ),
    )
    correct_review_count: int = Field(
        description="Review-state attempts that were not graded Again.",
    )
    postponement_count: int = Field(
        description="All explicit postponements recorded for this card.",
    )
    measured_count: int = Field(
        description="Attempts with a recorded duration.",
    )
    fastest_duration_ms: int | None
    slowest_duration_ms: int | None
    average_duration_ms: float | None
    total_duration_ms: int
    scheduled_interval_seconds: int | None = Field(
        description=(
            "Seconds of the interval scheduled by the most recent review; "
            "null for a card that has never been reviewed."
        ),
    )


class CardContextOut(BaseModel):
    """One batch read of the per-card details the Review panel needs."""

    preview: PreviewOut
    history: list[ReviewHistoryRowOut]
    stats: CardStatsOut
    flag: CardFlagOut
    burial: CardBurialOut
    suspension: CardSuspensionOut
    importance: CardImportanceOut
    retention: CardRetentionOut
