"""Inputs and read-port records for the graphics statistics report."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal, Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId

HistoryWindow = Literal["12m", "all"]
TimedWindow = Literal["1m", "3m", "1y", "all"]
ShortWindow = Literal["1m", "3m", "1y"]
HistogramRange = Literal["1m", "50", "95", "all"]
ReviewsMeasure = Literal["count", "time"]
StepsRange = Literal["1m", "1y", "all"]
StepsScope = Literal["preset", "collection"]
StepsKey = Literal[
    "again",
    "hard",
    "good",
    "again-then-good",
    "good-then-again",
    "lapse",
]

# Steps Stats sample groups, numbered as the fsrs4anki-helper SQL does. The
# report renders 1..5 (learning) first, then 0 (relearning).
STEPS_LAPSE = 0
STEPS_AGAIN = 1
STEPS_HARD = 2
STEPS_GOOD = 3
STEPS_AGAIN_THEN_GOOD = 4
STEPS_GOOD_THEN_AGAIN = 5
STEPS_RENDER_ORDER = (
    STEPS_AGAIN,
    STEPS_HARD,
    STEPS_GOOD,
    STEPS_AGAIN_THEN_GOOD,
    STEPS_GOOD_THEN_AGAIN,
    STEPS_LAPSE,
)
STEPS_KEY_BY_GROUP: dict[int, StepsKey] = {
    STEPS_AGAIN: "again",
    STEPS_HARD: "hard",
    STEPS_GOOD: "good",
    STEPS_AGAIN_THEN_GOOD: "again-then-good",
    STEPS_GOOD_THEN_AGAIN: "good-then-again",
    STEPS_LAPSE: "lapse",
}

MATURE_THRESHOLD_DAYS = 21
# "Supermature" in the Today summary: cards whose elapsed interval is at
# least 100 days. The threshold matches the statistics convention used by
# Anki stats extensions; it is reported in the response so the UI can label it.
SUPERMATURE_THRESHOLD_DAYS = 100

# Elapsed buckets used by the FSRS Stats activity aggregation (today table and
# true-retention table). They mirror ``ELAPSED_*`` but add a supermature bucket
# so one query serves both tables.
STEPS_ELAPSED_SAME_DAY = 0
STEPS_ELAPSED_YOUNG = 1
STEPS_ELAPSED_MATURE = 2
STEPS_ELAPSED_SUPERMATURE = 3

# Changing this threshold (or ``elapsed_bucket`` below) changes what the
# projection stores. Bump ``STATISTICS_RULE_VERSION`` in
# ``infrastructure/statistics/projections.py`` and run
# ``scripts/recompute_statistics.py`` when you do; otherwise reads stay on the
# exact raw-log fallback. See ADR 0210.

# The projection table stores one elapsed dimension instead of the raw
# ``elapsed_study_days``. The three values below are the only distinctions the
# report makes: a same-day review (0), a young review (1..20 days), and a mature
# review (21+ days). Keeping the dimension bounded keeps the aggregate small.
ELAPSED_SAME_DAY = 0
ELAPSED_YOUNG = 1
ELAPSED_MATURE = 2


def elapsed_bucket(elapsed_study_days: int) -> int:
    """Map an elapsed-day count to the projection's bounded dimension."""
    if elapsed_study_days <= 0:
        return ELAPSED_SAME_DAY
    if elapsed_study_days < MATURE_THRESHOLD_DAYS:
        return ELAPSED_YOUNG
    return ELAPSED_MATURE


def local_hour(review_time: datetime, utc_offset_minutes: int) -> int:
    """The hour of the review in the offset stored on the log itself.

    Uses the log's stored ``utc_offset_minutes`` so a later timezone change can
    never rewrite where history lands in the hourly breakdown.
    """
    return (review_time + timedelta(minutes=utc_offset_minutes)).hour


@dataclass(frozen=True, slots=True)
class ReviewBucket:
    """One exact aggregate row from the review-log statistics projection.

    A raw log is a bucket with ``count == 1``; the projection stores the
    additive count and duration for the same dimension tuple. Both paths feed
    the same report functions, so their output is identical by construction.
    """

    study_day: date
    hour: int
    rating: int
    state_before: int
    elapsed_bucket: int
    count: int
    duration_ms: int

    @property
    def key(self) -> tuple[date, int, int, int, int]:
        return (
            self.study_day,
            self.hour,
            self.rating,
            self.state_before,
            self.elapsed_bucket,
        )


@dataclass(frozen=True, slots=True)
class GraphicsStatsOptions:
    deck_id: UUID | None = None
    search: str = ""
    history: HistoryWindow = "12m"
    future_window: TimedWindow = "1m"
    include_backlog: bool = True
    reviews_window: TimedWindow = "1m"
    reviews_measure: ReviewsMeasure = "count"
    intervals_range: HistogramRange = "95"
    stability_range: HistogramRange = "95"
    hourly_window: ShortWindow = "3m"
    buttons_window: ShortWindow = "3m"
    added_window: TimedWindow = "1m"


@dataclass(frozen=True, slots=True)
class StepsStatsOptions:
    scope: StepsScope = "preset"
    preset_id: UUID | None = None
    range: StepsRange = "1m"
    desired_retention: float | None = None


@dataclass(frozen=True, slots=True)
class StepsSampleRecord:
    """One short-term observation: an anchor review and the next review's recall."""

    group: int
    delay_seconds: float
    recall: int


@dataclass(frozen=True, slots=True)
class StepsActivityBucket:
    """Review counts for one day, rating, state transition, and elapsed bucket.

    ``elapsed_bucket`` is one of the ``STEPS_ELAPSED_*`` values and describes
    the gap between this review and the previous one, matching the app's true
    retention approximation (the review log does not store the prior interval).
    """

    study_day: date
    rating: int
    state_before: int
    state_after: int
    elapsed_bucket: int
    count: int
    duration_ms: int


@dataclass(frozen=True, slots=True)
class StepsDailyTransitions:
    """Cards that graduated on a day, counted once per card."""

    study_day: date
    learned: int
    relearned: int


@dataclass(frozen=True, slots=True)
class StepsSummaryCard:
    """The card fields the FSRS Stats summary needs."""

    card_id: UUID
    preset_id: UUID
    state: int
    stability: float | None
    last_review: datetime | None
    suspended: bool


class StepsCurve(Protocol):
    """The one FSRS primitive Steps Stats needs from the scheduler engine.

    ``stability`` is in FSRS days; ``seconds_elapsed`` is raw wall-clock
    seconds. FSRS maths stay in ``fsrs_core``.
    """

    def retrievability_at_seconds(
        self,
        stability: float,
        seconds_elapsed: int,
        decay: float,
    ) -> float: ...


@dataclass(frozen=True, slots=True)
class ReviewLogRecord:
    """The review-log columns the report uses; no scheduling internals leak."""

    card_id: UUID
    rating: int
    review_time: datetime
    sequence: int
    log_id: UUID
    study_day: date
    utc_offset_minutes: int
    state_before: int
    elapsed_study_days: int
    duration_ms: int | None


class StatisticsRepository(Protocol):
    def projection_is_current(self, user_id: UserId) -> bool: ...

    def list_review_logs(
        self,
        user_id: UserId,
        card_ids: Collection[UUID] | None = None,
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewLogRecord]: ...

    def list_review_logs_for_notes(
        self,
        user_id: UserId,
        note_ids: Collection[UUID],
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewLogRecord]:
        """Logs for every card binding of the selected live notes.

        A note-type change soft-deletes the old bindings, so scoped reads must
        resolve history through the note rather than the current card ids.
        """
        ...

    def list_review_buckets(
        self,
        user_id: UserId,
        *,
        since_day: date | None = None,
        until_day: date | None = None,
    ) -> Sequence[ReviewBucket]: ...

    def list_deleted_review_buckets(
        self,
        user_id: UserId,
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewBucket]: ...

    def list_deleted_review_logs(
        self,
        user_id: UserId,
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewLogRecord]:
        """Logs whose note is no longer in the collection.

        The projection counts every stored log; an unscoped caller subtracts
        these grouped buckets from it so history for notes in the Recycle Bin
        never reaches the report. History for a soft-deleted card binding whose
        note is still live stays included.
        """
        ...

    def list_steps_samples(
        self,
        user_id: UserId,
        preset_id: UUID | None,
        *,
        since_day: date | None = None,
    ) -> Sequence[StepsSampleRecord]:
        """Short-term samples for cards in ``preset_id``, or all cards.

        ``preset_id=None`` is the whole-collection scope. The period applies to
        each sample's anchor review (the first learning review or the failing
        review), matching the add-on.
        """
        ...

    def list_steps_activity(
        self,
        user_id: UserId,
        preset_id: UUID | None,
        *,
        since_day: date,
    ) -> Sequence[StepsActivityBucket]:
        """Review aggregates for the Today and Retention tables."""
        ...

    def list_steps_daily_transitions(
        self,
        user_id: UserId,
        preset_id: UUID | None,
        *,
        since_day: date,
    ) -> Sequence[StepsDailyTransitions]:
        """Learned/relearned card counts per day, counted once per card."""
        ...

    def list_steps_summary_cards(
        self,
        user_id: UserId,
        preset_id: UUID | None,
    ) -> Sequence[StepsSummaryCard]:
        """Cards and their preset for the FSRS Stats summary."""
        ...

    def steps_review_time_ms(
        self,
        user_id: UserId,
        preset_id: UUID | None,
    ) -> int:
        """Total review time recorded for studied, non-suspended cards."""
        ...


def bucket_from_log(log: ReviewLogRecord) -> ReviewBucket:
    return ReviewBucket(
        study_day=log.study_day,
        hour=local_hour(log.review_time, log.utc_offset_minutes),
        rating=log.rating,
        state_before=log.state_before,
        elapsed_bucket=elapsed_bucket(log.elapsed_study_days),
        count=1,
        duration_ms=log.duration_ms or 0,
    )


def group_logs_into_buckets(
    logs: Sequence[ReviewLogRecord],
) -> tuple[ReviewBucket, ...]:
    """Fold raw logs into the exact projection dimensions.

    This is the reference path used by tests and by requests that cannot use
    the projection (deck or query scope, or soft-deleted history). It produces
    the same rows the projection stores.
    """
    grouped: dict[tuple[date, int, int, int, int], list[int]] = {}
    for log in logs:
        bucket = bucket_from_log(log)
        entry = grouped.get(bucket.key)
        if entry is None:
            grouped[bucket.key] = [bucket.count, bucket.duration_ms]
        else:
            entry[0] += bucket.count
            entry[1] += bucket.duration_ms
    return tuple(
        ReviewBucket(
            study_day=key[0],
            hour=key[1],
            rating=key[2],
            state_before=key[3],
            elapsed_bucket=key[4],
            count=values[0],
            duration_ms=values[1],
        )
        for key, values in sorted(grouped.items())
    )


__all__ = [
    "ELAPSED_MATURE",
    "ELAPSED_SAME_DAY",
    "ELAPSED_YOUNG",
    "GraphicsStatsOptions",
    "HistoryWindow",
    "HistogramRange",
    "MATURE_THRESHOLD_DAYS",
    "ReviewBucket",
    "ReviewLogRecord",
    "ReviewsMeasure",
    "ShortWindow",
    "StatisticsRepository",
    "STEPS_AGAIN",
    "STEPS_AGAIN_THEN_GOOD",
    "STEPS_GOOD",
    "STEPS_GOOD_THEN_AGAIN",
    "STEPS_HARD",
    "STEPS_KEY_BY_GROUP",
    "STEPS_LAPSE",
    "STEPS_RENDER_ORDER",
    "StepsCurve",
    "StepsDailyTransitions",
    "StepsKey",
    "StepsRange",
    "StepsSampleRecord",
    "StepsScope",
    "StepsStatsOptions",
    "StepsSummaryCard",
    "StepsActivityBucket",
    "SUPERMATURE_THRESHOLD_DAYS",
    "STEPS_ELAPSED_MATURE",
    "STEPS_ELAPSED_SAME_DAY",
    "STEPS_ELAPSED_SUPERMATURE",
    "STEPS_ELAPSED_YOUNG",
    "TimedWindow",
    "bucket_from_log",
    "elapsed_bucket",
    "group_logs_into_buckets",
    "local_hour",
]
