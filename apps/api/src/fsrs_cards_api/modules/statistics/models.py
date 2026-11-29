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

MATURE_THRESHOLD_DAYS = 21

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
    "TimedWindow",
    "bucket_from_log",
    "elapsed_bucket",
    "group_logs_into_buckets",
    "local_hour",
]
