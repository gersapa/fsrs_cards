"""Review submission DTOs built on fsrs_core results."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.domain.dto import ReviewOutcome, ReviewPreview, ReviewResult, StatsSummary
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.sessions.models import SessionState


@dataclass(frozen=True, slots=True)
class SubmitReviewCommand:
    session_id: UUID | None
    card_id: UUID
    rating: int
    expected_version: int | None = None
    duration_ms: int | None = None
    review_log_id: UUID | None = None
    presentation_id: UUID | None = None
    at: datetime | None = None
    bypass_limits: bool = False


@dataclass(frozen=True, slots=True)
class PresentationOptionRecord:
    option_id: UUID
    display_position: int
    text: str
    is_correct: bool
    selected: bool = False


@dataclass(frozen=True, slots=True)
class PresentationRecord:
    id: UUID
    user_id: UUID
    card_id: UUID
    review_log_id: UUID | None
    created_at: datetime
    served_at: datetime
    answered_at: datetime | None
    selected_option_id: UUID | None
    is_correct: bool | None
    options: tuple[PresentationOptionRecord, ...]


@dataclass(frozen=True, slots=True)
class PresentationOptionView:
    option_id: UUID
    text: str
    display_position: int
    is_correct: bool | None
    selected: bool = False


@dataclass(frozen=True, slots=True)
class PresentationView:
    presentation_id: UUID
    card_id: UUID
    note_id: UUID
    question: str
    options: tuple[PresentationOptionView, ...]
    selected_option_id: UUID | None
    selected_option_ids: tuple[UUID, ...]
    is_correct: bool | None
    served_at: datetime
    answered_at: datetime | None
    review_log_id: UUID | None


@dataclass(frozen=True, slots=True)
class ReviewSubmission:
    result: ReviewResult
    state: SessionState | None


@dataclass(frozen=True, slots=True)
class CramSubmission:
    """One Cram grade: authoritative (scheduled) or practice-only."""

    scheduled: bool
    card: Card
    rating: int
    result: ReviewResult | None = None
    preview: ReviewOutcome | None = None


@dataclass(frozen=True, slots=True)
class ReviewUndoSnapshot:
    """The pre-review values a review log cannot carry.

    Only the card's previous ``due`` and ``last_review`` are missing from the
    log; every other pre-review value comes from the log's ``*_before`` fields
    and ``sequence``. ``leech_action`` records an automatic leech side effect so
    undo can reverse exactly that action.
    """

    log_id: UUID
    user_id: UUID
    card_id: UUID
    due_before: datetime
    last_review_before: datetime | None
    leech_action: str | None
    created_at: datetime


@dataclass(frozen=True, slots=True)
class ReviewHistoryRow:
    """One review log plus the cumulative facts the history dialog shows.

    ``previous_scheduled_interval_seconds`` is the interval the previous review
    scheduled for this repetition (the interval the card was on when it
    happened); it is null on the first repetition and after a reset.
    """

    log: ReviewLog
    reps: int
    lapses: int
    postponements: int
    previous_scheduled_interval_seconds: int | None
    retrievability: float | None
    review_type: str


@dataclass(frozen=True, slots=True)
class CardStats:
    """Per-card aggregates for the Review stats sidebar.

    ``review_state_count`` counts logs graded from the review state, excluding
    learning and relearning. ``correct_review_count`` is the subset that was not
    ``Again``. Timing covers every log with a measured duration, whatever its
    state, and keeps a real ``0`` distinct from a missing measurement.
    """

    review_state_count: int
    correct_review_count: int
    postponement_count: int
    measured_count: int
    fastest_duration_ms: int | None
    slowest_duration_ms: int | None
    average_duration_ms: float | None
    total_duration_ms: int
    scheduled_interval_seconds: int | None


@dataclass(frozen=True, slots=True)
class CardHistoryBundle:
    """The history page and the full-history stats it was computed with."""

    rows: tuple[ReviewHistoryRow, ...]
    stats: CardStats


CurveRange = Literal["week", "month", "year", "all"]
CurveMode = Literal["first", "last"]
CurvePhase = Literal["past", "future"]


@dataclass(frozen=True, slots=True)
class ForgettingCurvePoint:
    """One sample of the card's estimated recall over time.

    ``stability`` and ``difficulty`` are the values written by the review that
    opened ``segment``; they stay constant until the next review. ``phase``
    splits the solid history from the dashed forecast at ``now``.
    """

    at: datetime
    retrievability: float
    stability: float
    difficulty: float
    elapsed_seconds: int
    segment: int
    phase: CurvePhase
    utc_offset_minutes: int


@dataclass(frozen=True, slots=True)
class ForgettingCurveReview:
    """A review instant inside the curve's domain.

    ``retrievability_before`` is the pre-grading estimate (the table's ``Ret``);
    it is null on a card's first review and on the first review after a reset.
    """

    sequence: int
    review_time: datetime
    rating: int
    retrievability_before: float | None
    stability_after: float
    difficulty_after: float
    utc_offset_minutes: int


@dataclass(frozen=True, slots=True)
class ForgettingCurve:
    """A read-only forgetting-curve projection for one card."""

    range: CurveRange
    mode: CurveMode
    now: datetime
    domain_start: datetime | None
    domain_end: datetime | None
    forecast_end: datetime | None
    due: datetime | None
    points: tuple[ForgettingCurvePoint, ...]
    reviews: tuple[ForgettingCurveReview, ...]
    truncated: bool


@dataclass(frozen=True, slots=True)
class CardFrameRow:
    """The card's content and study frame, rendered above the history table."""

    added_day: date
    edited_day: date
    first_review_day: date | None
    last_review_day: date | None


@dataclass(frozen=True, slots=True)
class NextReviewRow:
    """The card's current schedule: what the next repetition will look like.

    ``reps`` is the number of the upcoming repetition (the card's completed
    count plus one), and ``scheduled_interval_seconds`` is the ideal interval
    the most recent review scheduled, not the elapsed wait to ``due``.
    """

    card_id: UUID
    state: int
    due: datetime
    last_review: datetime | None
    reps: int
    lapses: int
    stability: float | None
    difficulty: float | None
    scheduled_interval_seconds: int | None
    postponements: int
    retrievability: float | None
    review_type: str
    utc_offset_minutes: int | None
    frame: CardFrameRow | None


@dataclass(frozen=True, slots=True)
class ReviewUndo:
    log: ReviewLog
    card: Card
    session: SessionState | None


@dataclass(frozen=True, slots=True)
class HistoryRescheduleItem:
    """One card's outcome from a full-history reschedule.

    ``postponed`` / ``advanced`` / ``unchanged`` classify the due-date movement
    (later, earlier, same), matching ADR 0093. ``skipped`` covers non-review,
    suspended, buried, or inactive cards; ``failed`` is a per-card error that
    did not stop the batch.
    """

    card_id: UUID
    outcome: str
    old_due: datetime | None
    new_due: datetime | None
    old_stability: float | None
    new_stability: float | None
    old_difficulty: float | None
    new_difficulty: float | None
    message: str | None = None


@dataclass(frozen=True, slots=True)
class PresetRescheduleReport:
    """The final outcome of a preset-scoped reschedule run.

    ``status`` is ``completed``, ``cancelled``, ``stopped``, or ``failed``.
    A stopped or failed run keeps every card that already finished. ``reason``
    explains a stopped run (``preset_changed`` or ``disabled``), a cancelled
    run (``cancelled``), or a failed one (``error``).
    """

    preset_id: UUID
    preset_version: int
    status: str
    reason: str | None
    eligible: int
    processed: int
    postponed: int
    advanced: int
    unchanged: int
    skipped: int
    failed: int
    message: str | None = None


@dataclass(frozen=True, slots=True)
class StatsReport:
    summary: StatsSummary
    kind_breakdown: Mapping[str, int]

    @property
    def from_day(self) -> StudyDay:
        return self.summary.retention.from_day

    @property
    def to_day(self) -> StudyDay:
        return self.summary.retention.to_day


__all__ = [
    "CardFrameRow",
    "CramSubmission",
    "NextReviewRow",
    "ReviewHistoryRow",
    "ReviewLog",
    "ReviewPreview",
    "ReviewSubmission",
    "ReviewUndo",
    "ReviewUndoSnapshot",
    "StatsReport",
    "SubmitReviewCommand",
]
