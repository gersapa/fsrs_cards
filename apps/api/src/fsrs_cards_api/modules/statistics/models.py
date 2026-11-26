"""Inputs and read-port records for the graphics statistics report."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal, Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId

HistoryWindow = Literal["12m", "all"]
TimedWindow = Literal["1m", "3m", "1y", "all"]
ShortWindow = Literal["1m", "3m", "1y"]
HistogramRange = Literal["1m", "50", "95", "all"]
ReviewsMeasure = Literal["count", "time"]

MATURE_THRESHOLD_DAYS = 21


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
    def list_review_logs(
        self,
        user_id: UserId,
        card_ids: Collection[UUID] | None = None,
        *,
        since_day: date | None = None,
    ) -> Sequence[ReviewLogRecord]: ...


__all__ = [
    "GraphicsStatsOptions",
    "HistoryWindow",
    "HistogramRange",
    "MATURE_THRESHOLD_DAYS",
    "ReviewLogRecord",
    "ReviewsMeasure",
    "ShortWindow",
    "StatisticsRepository",
    "TimedWindow",
]
