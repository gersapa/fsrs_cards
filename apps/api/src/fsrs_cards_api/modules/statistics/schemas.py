"""HTTP response schemas for the graphics statistics window."""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel

from fsrs_cards_api.modules.statistics.models import (
    GraphicsStatsOptions,
    HistogramRange,
    HistoryWindow,
    ReviewsMeasure,
    ShortWindow,
    TimedWindow,
)


class CategoryCountOut(BaseModel):
    key: str
    label: str
    count: int
    time_ms: int
    percentage: float


class TodayStatsOut(BaseModel):
    total: int
    time_ms: int
    categories: list[CategoryCountOut]


class FutureDueDayOut(BaseModel):
    day: date
    count: int
    cumulative: int


class FutureDueOut(BaseModel):
    backlog: int
    days: list[FutureDueDayOut]
    total: int
    due_tomorrow: int
    average: float
    daily_load: float
    window_end: date


class CalendarDayOut(BaseModel):
    day: date
    count: int


class CalendarOut(BaseModel):
    years: list[int]
    days: list[CalendarDayOut]
    max_count: int


class ReviewsBucketOut(BaseModel):
    label: str
    start_day: date
    reviews: int
    time_ms: int


class ReviewsOut(BaseModel):
    buckets: list[ReviewsBucketOut]
    total_reviews: int
    total_time_ms: int
    measure: ReviewsMeasure


class CardCountSliceOut(BaseModel):
    key: str
    label: str
    count: int
    percentage: float


class CardCountsOut(BaseModel):
    slices: list[CardCountSliceOut]
    buried_slices: list[CardCountSliceOut]
    suspended: int
    buried: int
    total: int
    cards: int
    young_threshold_days: int


class HistogramBinOut(BaseModel):
    low: float
    high: float
    count: int


class IntervalDistributionOut(BaseModel):
    bins: list[HistogramBinOut]
    median: float
    p50: float
    p95: float
    maximum: float
    total: int
    range: HistogramRange


class DifficultyDistributionOut(BaseModel):
    bins: list[HistogramBinOut]
    median: float
    total: int


class RetrievabilityDistributionOut(BaseModel):
    bins: list[HistogramBinOut]
    average: float
    median: float
    estimated_knowledge: int
    cards: int
    notes: int


class RetentionRowOut(BaseModel):
    period: str
    young: float | None
    mature: float | None
    total: float | None
    young_count: int
    mature_count: int
    count: int


class RetentionOut(BaseModel):
    rows: list[RetentionRowOut]
    threshold_days: int


class HourlyPointOut(BaseModel):
    hour: int
    reviews: int
    passed: int
    success_rate: float | None


class HourlyBreakdownOut(BaseModel):
    points: list[HourlyPointOut]
    total: int
    passed: int
    success_rate: float | None


class AnswerButtonCategoryOut(BaseModel):
    key: str
    label: str
    again: int
    hard: int
    good: int
    easy: int
    total: int


class AnswerButtonsOut(BaseModel):
    categories: list[AnswerButtonCategoryOut]
    total: int


class AddedBucketOut(BaseModel):
    label: str
    start_day: date
    count: int


class AddedOut(BaseModel):
    buckets: list[AddedBucketOut]
    total: int


class OverviewCountsOut(BaseModel):
    """Collection-level card counts, matching Anki's main-window counters."""

    new: int
    learn: int
    review: int
    due: int
    total: int
    cards: int
    mature: int
    young: int


class OverviewHeatmapDayOut(BaseModel):
    day: date
    count: int


class OverviewHeatmapOut(BaseModel):
    days: list[OverviewHeatmapDayOut]
    max_count: int
    active_days: int
    daily_average: int
    days_learned_percent: int
    longest_streak: int
    current_streak: int


class OverviewStatsOut(BaseModel):
    """The collection, deck, or query overview shown by the Overview panel."""

    generated_at: datetime
    today: date
    deck_id: UUID | None
    query: str = ""
    title: str
    studied_cards: int
    studied_time_ms: int
    seconds_per_card: float
    cards_per_minute: float
    minutes_remaining: int
    counts: OverviewCountsOut
    done_in_days: int | None
    done_on: date | None
    total_time_ms: int
    past_week_time_ms: int
    heatmap: OverviewHeatmapOut


class GraphicsStatsOut(BaseModel):
    generated_at: datetime
    today: date
    deck_id: UUID | None
    search: str
    today_stats: TodayStatsOut
    future_due: FutureDueOut
    calendar: CalendarOut
    reviews: ReviewsOut
    card_counts: CardCountsOut
    review_intervals: IntervalDistributionOut
    card_stability: IntervalDistributionOut
    card_difficulty: DifficultyDistributionOut
    card_retrievability: RetrievabilityDistributionOut
    retention: RetentionOut
    hourly_breakdown: HourlyBreakdownOut
    answer_buttons: AnswerButtonsOut
    added: AddedOut


class GraphicsStatsQuery(BaseModel):
    """Validated query string for the report endpoint."""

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

    def to_options(self) -> GraphicsStatsOptions:
        return GraphicsStatsOptions(
            deck_id=self.deck_id,
            search=self.search.strip(),
            history=self.history,
            future_window=self.future_window,
            include_backlog=self.include_backlog,
            reviews_window=self.reviews_window,
            reviews_measure=self.reviews_measure,
            intervals_range=self.intervals_range,
            stability_range=self.stability_range,
            hourly_window=self.hourly_window,
            buttons_window=self.buttons_window,
            added_window=self.added_window,
        )


__all__ = [
    "AddedBucketOut",
    "AddedOut",
    "AnswerButtonCategoryOut",
    "AnswerButtonsOut",
    "CalendarDayOut",
    "CalendarOut",
    "CardCountSliceOut",
    "CardCountsOut",
    "CategoryCountOut",
    "DifficultyDistributionOut",
    "FutureDueDayOut",
    "FutureDueOut",
    "GraphicsStatsOut",
    "GraphicsStatsQuery",
    "HistogramBinOut",
    "HourlyBreakdownOut",
    "HourlyPointOut",
    "IntervalDistributionOut",
    "OverviewCountsOut",
    "OverviewHeatmapDayOut",
    "OverviewHeatmapOut",
    "OverviewStatsOut",
    "RetentionOut",
    "RetentionRowOut",
    "RetrievabilityDistributionOut",
    "ReviewsBucketOut",
    "ReviewsOut",
    "TodayStatsOut",
]
