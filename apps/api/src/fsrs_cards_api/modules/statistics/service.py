"""Build the Anki-style graphics statistics report from read-only data."""

from __future__ import annotations

from bisect import bisect_right
from collections import Counter
from collections.abc import Sequence
from datetime import date, datetime, timedelta
from math import ceil, fsum
from uuid import UUID

from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import DeckNotFound
from fsrs_cards_api.modules.content.models import Deck, StatisticsCard
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.statistics.models import (
    MATURE_THRESHOLD_DAYS,
    GraphicsStatsOptions,
    HistogramRange,
    HistoryWindow,
    ReviewLogRecord,
    ReviewsMeasure,
    ShortWindow,
    StatisticsRepository,
    TimedWindow,
)
from fsrs_cards_api.modules.statistics.schemas import (
    AddedBucketOut,
    AddedOut,
    AnswerButtonCategoryOut,
    AnswerButtonsOut,
    CalendarDayOut,
    CalendarOut,
    CardCountSliceOut,
    CardCountsOut,
    CategoryCountOut,
    DifficultyDistributionOut,
    FutureDueDayOut,
    FutureDueOut,
    GraphicsStatsOut,
    HistogramBinOut,
    HourlyBreakdownOut,
    HourlyPointOut,
    IntervalDistributionOut,
    OverviewCountsOut,
    OverviewHeatmapDayOut,
    OverviewHeatmapOut,
    OverviewStatsOut,
    RetentionOut,
    RetentionRowOut,
    RetrievabilityDistributionOut,
    ReviewsBucketOut,
    ReviewsOut,
    TodayStatsOut,
)

MONTHS = (
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
)
PERIODS = ("Today", "Yesterday", "Last week", "Last month", "Last year")
HISTORY_DAYS = {"1m": 30, "3m": 90, "1y": 365}
OVERVIEW_HEATMAP_DAYS = 365

# FSRS-6's default decay term if a stored parameter list is unexpectedly short.
DEFAULT_DECAY = 0.1542


class GraphicsStatisticsService:
    def __init__(
        self,
        content: ContentService,
        repository: StatisticsRepository,
        clock: Clock,
    ) -> None:
        self._content = content
        self._repository = repository
        self._clock = clock

    def report(
        self,
        user_id: UserId,
        options: GraphicsStatsOptions,
    ) -> GraphicsStatsOut:
        now = self._clock.now_utc()
        settings = self._content.get_settings(user_id)
        decks = self._content.list_decks(user_id)
        if options.deck_id is not None and options.deck_id not in {
            deck.id for deck in decks
        }:
            raise DeckNotFound(options.deck_id)
        today = settings.calendar.study_day(now).value
        rows = self._content.statistics_cards(
            user_id,
            deck_id=options.deck_id,
            search=options.search,
        )
        card_ids = {row.card_id for row in rows}
        filtered_scope = options.deck_id is not None or options.search != ""
        since_day = _graphics_since_day(options, today)
        logs = tuple(
            log
            for log in self._repository.list_review_logs(
                user_id,
                card_ids if filtered_scope else None,
                since_day=since_day,
            )
            if log.card_id in card_ids
        )
        presets = self._content.list_presets(user_id)
        deck_by_id = {deck.id: deck for deck in decks}
        preset_by_id: dict[UUID, SchedulingPreset] = {
            UUID(str(preset.id)): preset for preset in presets
        }

        return GraphicsStatsOut(
            generated_at=now,
            today=today,
            deck_id=options.deck_id,
            search=options.search,
            today_stats=_today(logs, today),
            future_due=_future_due(rows, today, options.future_window),
            calendar=_calendar(logs, today, options.history),
            reviews=_reviews(logs, today, options.reviews_window, options.reviews_measure),
            card_counts=_card_counts(rows),
            review_intervals=_intervals(rows, options.intervals_range),
            card_stability=_stability(rows, options.stability_range),
            card_difficulty=_difficulty(rows),
            card_retrievability=_retrievability(
                rows,
                now,
                deck_by_id,
                preset_by_id,
            ),
            retention=_retention(logs, today),
            hourly_breakdown=_hourly(logs, today, options.hourly_window),
            answer_buttons=_answer_buttons(logs, today, options.buttons_window),
            added=_added(rows, today, options.added_window),
        )

    def overview(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None = None,
        query: str = "",
    ) -> OverviewStatsOut:
        """Build the overview used by the Overview panel widgets.

        With no scope it covers the whole collection; with a deck it covers that
        deck and its descendants; with a Browser query it covers every matching
        card. The figures mirror Anki's main window: today's reviews and time,
        the New/Learn/Review/Due/Total counters, study time totals, and a
        one-year review heatmap with streak and consistency summaries.
        """
        query = query.strip()
        now = self._clock.now_utc()
        settings = self._content.get_settings(user_id)
        study_day = settings.calendar.study_day(now)
        today = study_day.value
        due_before = settings.calendar.day_start(study_day.add_days(1))
        decks = tuple(self._content.list_decks(user_id))
        deck_by_id = {deck.id: deck for deck in decks}
        if deck_id is None:
            scoped_decks = decks
            title = _query_title(query) if query else "All Decks"
        else:
            if deck_id not in deck_by_id:
                raise DeckNotFound(deck_id)
            scoped_ids = _descendant_deck_ids(decks, deck_id)
            scoped_decks = tuple(deck for deck in decks if deck.id in scoped_ids)
            title = _deck_path(deck_by_id, deck_id)
        rows = self._content.statistics_cards(
            user_id,
            deck_id=deck_id,
            search=query,
        )
        if deck_id is None and not query:
            logs = tuple(self._repository.list_review_logs(user_id))
        else:
            card_ids = {row.card_id for row in rows}
            logs = tuple(
                log
                for log in self._repository.list_review_logs(user_id, card_ids)
                if log.card_id in card_ids
            )
        if deck_id is None and query:
            matched_deck_ids = {row.deck_id for row in rows}
            scoped_decks = tuple(
                deck for deck in decks if deck.id in matched_deck_ids
            )

        today_logs = [log for log in logs if log.study_day == today]
        studied_cards = len(today_logs)
        studied_time_ms = sum(log.duration_ms or 0 for log in today_logs)
        studied_seconds = studied_time_ms / 1000
        cards_per_minute = (
            studied_cards / studied_seconds * 60 if studied_seconds > 0 else 0.0
        )
        counts = _overview_counts(rows, due_before)
        done_in_days, done_on = _collection_done(
            counts,
            today,
            scoped_decks,
            self._content.list_presets(user_id),
        )
        minutes_remaining = (
            ceil(counts.total / max(1.0, cards_per_minute))
            if counts.total > 0
            else 0
        )
        week_start = today - timedelta(days=6)
        return OverviewStatsOut(
            generated_at=now,
            today=today,
            deck_id=deck_id,
            query=query,
            title=title,
            studied_cards=studied_cards,
            studied_time_ms=studied_time_ms,
            seconds_per_card=(
                studied_seconds / studied_cards if studied_cards else 0.0
            ),
            cards_per_minute=cards_per_minute,
            minutes_remaining=minutes_remaining,
            counts=counts,
            done_in_days=done_in_days,
            done_on=done_on,
            total_time_ms=sum(log.duration_ms or 0 for log in logs),
            past_week_time_ms=sum(
                log.duration_ms or 0
                for log in logs
                if log.study_day >= week_start
            ),
            heatmap=_overview_heatmap(logs, today),
        )


# -- Overview --------------------------------------------------------------


def _descendant_deck_ids(decks: Sequence[Deck], root: UUID) -> set[UUID]:
    children: dict[UUID | None, list[UUID]] = {}
    for deck in decks:
        children.setdefault(deck.parent_id, []).append(deck.id)
    resolved: set[UUID] = set()
    stack = [root]
    while stack:
        current = stack.pop()
        if current in resolved:
            continue
        resolved.add(current)
        stack.extend(children.get(current, []))
    return resolved


def _deck_path(deck_by_id: dict[UUID, Deck], deck_id: UUID) -> str:
    parts: list[str] = []
    seen: set[UUID] = set()
    current = deck_by_id.get(deck_id)
    while current is not None and current.id not in seen:
        parts.append(current.name)
        seen.add(current.id)
        current = (
            deck_by_id.get(current.parent_id)
            if current.parent_id is not None
            else None
        )
    return "::".join(reversed(parts)) or "All Decks"


def _query_title(query: str) -> str:
    """A readable title for a Browser-query overview scope."""
    value = query.strip()
    lowered = value.lower()
    if lowered.startswith("tag:"):
        tag = value[4:].strip().strip('"')
        return tag or "Tag"
    return f"Search: {value}" if value else "All Decks"


def _overview_counts(
    rows: Sequence[StatisticsCard],
    due_before: datetime,
) -> OverviewCountsOut:
    """Count active cards by today's workload.

    REVIEW cards are due for their whole study day, matching the Today
    buckets, the deck list, and the review queue; LEARNING steps remain
    minute-level. ``due_before`` is the exclusive start of the next study day.
    """
    active = [row for row in rows if not row.suspended and not row.buried]
    new = sum(1 for row in active if row.state == 0)
    learn = sum(
        1
        for row in active
        if row.state in (1, 3) and row.due < due_before
    )
    review = sum(
        1
        for row in active
        if row.state == 2 and row.due < due_before
    )
    review_cards = [row for row in active if row.state == 2]
    mature = sum(
        1
        for row in review_cards
        if row.stability is not None
        and row.stability >= MATURE_THRESHOLD_DAYS
    )
    young = sum(
        1
        for row in review_cards
        if row.stability is None
        or row.stability < MATURE_THRESHOLD_DAYS
    )
    return OverviewCountsOut(
        new=new,
        learn=learn,
        review=review,
        due=learn + review,
        total=new + learn + review,
        cards=len(active),
        mature=mature,
        young=young,
    )


def _collection_done(
    counts: OverviewCountsOut,
    today: date,
    decks: Sequence[Deck],
    presets: Sequence[SchedulingPreset],
) -> tuple[int | None, date | None]:
    """Estimate finishing every due card using the collection's daily limits.

    Daily limits are per deck: every deck contributes its own persistent
    override or its preset's limits, even when several decks share a preset. A
    zero limit with cards waiting is treated as unknown, matching Deck Summary.
    """
    preset_by_id = {UUID(str(preset.id)): preset for preset in presets}
    new_per_day = 0
    review_per_day = 0
    for deck in decks:
        preset = preset_by_id.get(UUID(str(deck.preset_id)))
        if preset is None:
            continue
        new_per_day += (
            deck.new_per_day
            if deck.new_per_day is not None
            else preset.limits.new_per_day
        )
        review_per_day += (
            deck.reviews_per_day
            if deck.reviews_per_day is not None
            else preset.limits.reviews_per_day
        )
    if (counts.new > 0 and new_per_day <= 0) or (
        counts.review > 0 and review_per_day <= 0
    ):
        return None, None
    new_days = ceil(counts.new / new_per_day) if new_per_day > 0 else 0
    review_days = (
        ceil(counts.review / review_per_day) if review_per_day > 0 else 0
    )
    days = max(new_days, review_days)
    return days, today + timedelta(days=days)


def _overview_heatmap(
    logs: Sequence[ReviewLogRecord],
    today: date,
) -> OverviewHeatmapOut:
    start = today - timedelta(days=OVERVIEW_HEATMAP_DAYS - 1)
    counts = Counter(
        log.study_day
        for log in logs
        if start <= log.study_day <= today
    )
    active_days = sorted(counts)
    total_reviews = sum(counts.values())
    longest, current = _streaks(active_days, today)
    return OverviewHeatmapOut(
        days=[
            OverviewHeatmapDayOut(day=day, count=counts[day])
            for day in active_days
        ],
        max_count=max(counts.values(), default=0),
        active_days=len(active_days),
        daily_average=round(total_reviews / max(1, len(active_days))),
        days_learned_percent=round(
            len(active_days) / OVERVIEW_HEATMAP_DAYS * 100
        ),
        longest_streak=longest,
        current_streak=current,
    )


def _streaks(days: Sequence[date], today: date) -> tuple[int, int]:
    """Return (longest, current) streaks for sorted review days.

    A current streak survives a day without activity only until the next
    calendar day ends, matching the Review Heatmap add-on.
    """
    if not days:
        return 0, 0
    longest = 1
    run = 1
    for previous, day in zip(days, days[1:], strict=False):
        run = run + 1 if day == previous + timedelta(days=1) else 1
        longest = max(longest, run)
    last = days[-1]
    current = run if last in (today, today - timedelta(days=1)) else 0
    return longest, current


# -- Today -----------------------------------------------------------------


def _review_category(log: ReviewLogRecord) -> str:
    if log.state_before in (0, 1):
        return "learning"
    if log.state_before == 3:
        return "relearning"
    return "young" if log.elapsed_study_days < MATURE_THRESHOLD_DAYS else "mature"


def _graphics_since_day(
    options: GraphicsStatsOptions,
    today: date,
) -> date | None:
    if options.history == "all" or options.reviews_window == "all":
        return None
    days = max(365, HISTORY_DAYS.get(options.reviews_window, 0))
    return today - timedelta(days=days)


def _today(logs: Sequence[ReviewLogRecord], today: date) -> TodayStatsOut:
    counts: Counter[str] = Counter()
    time_ms: Counter[str] = Counter()
    for log in logs:
        if log.study_day != today:
            continue
        key = _review_category(log)
        counts[key] += 1
        time_ms[key] += log.duration_ms or 0
    total = sum(counts.values())
    labels = {
        "learning": "Learning",
        "young": "Young",
        "mature": "Mature",
        "relearning": "Relearning",
    }
    categories = [
        CategoryCountOut(
            key=key,
            label=labels[key],
            count=counts[key],
            time_ms=time_ms[key],
            percentage=(counts[key] / total * 100) if total else 0.0,
        )
        for key in ("learning", "young", "mature", "relearning")
    ]
    return TodayStatsOut(
        total=total,
        time_ms=sum(time_ms.values()),
        categories=categories,
    )


# -- Future due ------------------------------------------------------------


def _future_due(
    rows: Sequence[StatisticsCard],
    today: date,
    window: TimedWindow,
) -> FutureDueOut:
    scheduled = [
        row
        for row in rows
        if row.state in (1, 2, 3) and not row.suspended and not row.buried
    ]
    backlog = sum(1 for row in scheduled if row.due_day <= today)
    by_day = Counter(
        row.due_day for row in scheduled if row.due_day > today
    )
    if window == "all":
        last_day = max(by_day, default=today)
        window_days = max(1, (last_day - today).days)
    else:
        window_days = HISTORY_DAYS[window]
    window_end = today + timedelta(days=window_days)
    selected = [
        (day, by_day[day])
        for day in sorted(by_day)
        if day <= window_end
    ]
    cumulative = 0
    days: list[FutureDueDayOut] = []
    for day, count in selected:
        cumulative += count
        days.append(
            FutureDueDayOut(day=day, count=count, cumulative=cumulative)
        )
    total = sum(count for _day, count in selected)
    average = total / window_days if window_days else 0.0
    return FutureDueOut(
        backlog=backlog,
        days=days,
        total=total,
        due_tomorrow=by_day.get(today + timedelta(days=1), 0),
        average=round(average, 2),
        daily_load=round(average, 2),
        window_end=window_end,
    )


# -- Calendar and review volume --------------------------------------------


def _calendar(
    logs: Sequence[ReviewLogRecord],
    today: date,
    history: HistoryWindow,
) -> CalendarOut:
    if history == "12m":
        start = today - timedelta(days=364)
    else:
        start = min((log.study_day for log in logs), default=today)
    counts = Counter(
        log.study_day
        for log in logs
        if start <= log.study_day <= today
    )
    days = [
        CalendarDayOut(day=day, count=count)
        for day, count in sorted(counts.items())
    ]
    years = sorted({day.year for day in counts} | {today.year})
    return CalendarOut(
        years=years,
        days=days,
        max_count=max(counts.values(), default=0),
    )


def _window_start(
    window: TimedWindow,
    today: date,
    logs: Sequence[ReviewLogRecord],
) -> date:
    if window == "all":
        return min((log.study_day for log in logs), default=today)
    return today - timedelta(days=HISTORY_DAYS[window] - 1)


def _bucket_ranges(
    start: date,
    today: date,
    window: TimedWindow,
    *,
    all_history: bool,
) -> list[tuple[date, str]]:
    ranges: list[tuple[date, str]] = []
    if window == "1m":
        day = start
        while day <= today:
            ranges.append((day, f"{MONTHS[day.month - 1]} {day.day}"))
            day += timedelta(days=1)
        return ranges
    if window == "3m":
        day = start - timedelta(days=start.weekday())
        while day <= today:
            ranges.append((day, f"{MONTHS[day.month - 1]} {day.day}"))
            day += timedelta(days=7)
        return ranges
    month = date(start.year, start.month, 1)
    while month <= today:
        label = (
            f"{MONTHS[month.month - 1]} {month.year}"
            if all_history
            else MONTHS[month.month - 1]
        )
        ranges.append((month, label))
        month = (
            date(month.year + 1, 1, 1)
            if month.month == 12
            else date(month.year, month.month + 1, 1)
        )
    return ranges


def _reviews(
    logs: Sequence[ReviewLogRecord],
    today: date,
    window: TimedWindow,
    measure: ReviewsMeasure,
) -> ReviewsOut:
    start = _window_start(window, today, logs)
    selected = [log for log in logs if start <= log.study_day <= today]
    ranges = _bucket_ranges(
        start,
        today,
        window,
        all_history=window == "all",
    )
    # Buckets are contiguous and sorted, so one pass over the logs assigns each
    # to its bucket instead of rescanning the whole list per bucket.
    starts = [bucket_start for bucket_start, _ in ranges]
    reviews = [0] * len(ranges)
    time_ms = [0] * len(ranges)
    for log in selected:
        index = bisect_right(starts, log.study_day) - 1
        if index < 0:
            continue
        reviews[index] += 1
        time_ms[index] += log.duration_ms or 0
    buckets: list[ReviewsBucketOut] = [
        ReviewsBucketOut(
            label=label,
            start_day=bucket_start,
            reviews=reviews[index],
            time_ms=time_ms[index],
        )
        for index, (bucket_start, label) in enumerate(ranges)
    ]
    return ReviewsOut(
        buckets=buckets,
        total_reviews=len(selected),
        total_time_ms=sum(log.duration_ms or 0 for log in selected),
        measure=measure,
    )


# -- Current card counts ---------------------------------------------------


def _interval_days(row: StatisticsCard) -> float | None:
    if row.last_review is None:
        return None
    seconds = (row.due - row.last_review).total_seconds()
    return max(0.0, seconds / 86400)


def _card_category(row: StatisticsCard) -> str:
    if row.state == 0:
        return "new"
    if row.state == 1:
        return "learning"
    if row.state == 3:
        return "relearning"
    interval = _interval_days(row) or 0.0
    return "young" if interval < MATURE_THRESHOLD_DAYS else "mature"


def _card_counts(rows: Sequence[StatisticsCard]) -> CardCountsOut:
    active = [row for row in rows if not row.suspended and not row.buried]
    counts = Counter(_card_category(row) for row in active)
    total = len(active)
    labels = {
        "new": "New",
        "learning": "Learning",
        "relearning": "Relearning",
        "young": "Young",
        "mature": "Mature",
    }
    slices = [
        CardCountSliceOut(
            key=key,
            label=labels[key],
            count=counts[key],
            percentage=(counts[key] / total * 100) if total else 0.0,
        )
        for key in ("new", "learning", "relearning", "young", "mature")
    ]
    return CardCountsOut(
        slices=slices,
        suspended=sum(1 for row in rows if row.suspended),
        buried=sum(1 for row in rows if row.buried),
        total=total,
        cards=len(rows),
        young_threshold_days=MATURE_THRESHOLD_DAYS,
    )


# -- Distributions ---------------------------------------------------------


def _percentile_sorted(ordered: Sequence[float], percentile: float) -> float:
    if not ordered:
        return 0.0
    index = min(
        len(ordered) - 1,
        max(0, int(round((percentile / 100) * (len(ordered) - 1)))),
    )
    return ordered[index]


def _percentile(values: Sequence[float], percentile: float) -> float:
    return _percentile_sorted(sorted(values), percentile)


def _histogram(values: Sequence[float], max_bins: int = 60) -> list[HistogramBinOut]:
    if not values:
        return []
    maximum = max(values)
    if maximum <= 0:
        return [HistogramBinOut(low=0.0, high=0.0, count=len(values))]
    bin_count = min(max_bins, max(1, int(ceil(maximum))))
    width = maximum / bin_count
    counts = [0] * bin_count
    for value in values:
        index = min(bin_count - 1, int(value / width))
        counts[index] += 1
    return [
        HistogramBinOut(
            low=round(index * width, 2),
            high=round((index + 1) * width, 2),
            count=count,
        )
        for index, count in enumerate(counts)
    ]


def _intervals(
    rows: Sequence[StatisticsCard],
    histogram_range: HistogramRange,
) -> IntervalDistributionOut:
    values = [
        _interval_days(row)
        for row in rows
        if row.state == 2 and not row.suspended
    ]
    usable = [value for value in values if value is not None]
    ordered = sorted(usable)
    return IntervalDistributionOut(
        bins=_histogram(usable),
        median=_percentile_sorted(ordered, 50),
        p50=_percentile_sorted(ordered, 50),
        p95=_percentile_sorted(ordered, 95),
        maximum=max(usable, default=0.0),
        total=len(usable),
        range=histogram_range,
    )


def _stability(
    rows: Sequence[StatisticsCard],
    histogram_range: HistogramRange,
) -> IntervalDistributionOut:
    values = [
        float(row.stability)
        for row in rows
        if row.state in (1, 2, 3)
        and row.stability is not None
        and not row.suspended
    ]
    ordered = sorted(values)
    return IntervalDistributionOut(
        bins=_histogram(values),
        median=_percentile_sorted(ordered, 50),
        p50=_percentile_sorted(ordered, 50),
        p95=_percentile_sorted(ordered, 95),
        maximum=max(values, default=0.0),
        total=len(values),
        range=histogram_range,
    )


def _difficulty(rows: Sequence[StatisticsCard]) -> DifficultyDistributionOut:
    values = [
        float(row.difficulty)
        for row in rows
        if row.state in (1, 2, 3)
        and row.difficulty is not None
        and not row.suspended
    ]
    counts = [0] * 10
    for value in values:
        index = min(9, max(0, int(value) - 1))
        counts[index] += 1
    bins = [
        HistogramBinOut(low=float(index + 1), high=float(index + 2), count=count)
        for index, count in enumerate(counts)
    ]
    return DifficultyDistributionOut(
        bins=bins,
        median=_percentile(values, 50) * 10,
        total=len(values),
    )


def _retrievability(
    rows: Sequence[StatisticsCard],
    now: datetime,
    decks: dict[UUID, Deck],
    presets: dict[UUID, SchedulingPreset],
) -> RetrievabilityDistributionOut:
    cards = [row for row in rows if row.state in (1, 2, 3) and row.stability]
    values: list[float] = []
    note_ids: set[UUID] = set()
    # The decay and its derived factor depend only on the deck's preset, so
    # compute them once per preset instead of once per card.
    curves: dict[UUID | None, tuple[float, float]] = {}
    for row in cards:
        if row.last_review is None or not row.stability:
            continue
        deck = decks.get(row.deck_id)
        preset = presets.get(deck.preset_id) if deck is not None else None
        preset_id = preset.id if preset is not None else None
        curve = curves.get(preset_id)
        if curve is None:
            parameters = preset.scheduler.parameters if preset is not None else ()
            decay = -float(parameters[-1]) if parameters else -DEFAULT_DECAY
            curve = (decay, 0.9 ** (1 / decay) - 1)
            curves[preset_id] = curve
        decay, factor = curve
        elapsed = max(0.0, (now - row.last_review).total_seconds() / 86400)
        value = (1 + factor * elapsed / float(row.stability)) ** decay
        values.append(min(1.0, max(0.0, value)))
        note_ids.add(row.note_id)
    counts = [0] * 20
    for value in values:
        counts[min(19, int(value * 20))] += 1
    bins = [
        HistogramBinOut(
            low=round(index * 5.0, 2),
            high=round((index + 1) * 5.0, 2),
            count=count,
        )
        for index, count in enumerate(counts)
    ]
    return RetrievabilityDistributionOut(
        bins=bins,
        average=(fsum(values) / len(values) * 100) if values else 0.0,
        median=_percentile(values, 50) * 100,
        estimated_knowledge=round(sum(values)),
        cards=len(values),
        notes=len(note_ids),
    )


# -- Retention and answer patterns -----------------------------------------


def _retention(
    logs: Sequence[ReviewLogRecord],
    today: date,
) -> RetentionOut:
    reviews = [
        log
        for log in logs
        if log.state_before == 2 and log.elapsed_study_days >= 1
    ]
    starts = {
        "Today": today,
        "Yesterday": today - timedelta(days=1),
        "Last week": today - timedelta(days=6),
        "Last month": today - timedelta(days=29),
        "Last year": today - timedelta(days=364),
    }
    rows: list[RetentionRowOut] = []
    for period in PERIODS:
        start = starts[period]
        end = (
            today - timedelta(days=1)
            if period == "Yesterday"
            else today
        )
        subset = [
            log for log in reviews if start <= log.study_day <= end
        ]
        young = [
            log
            for log in subset
            if log.elapsed_study_days < MATURE_THRESHOLD_DAYS
        ]
        mature = [
            log
            for log in subset
            if log.elapsed_study_days >= MATURE_THRESHOLD_DAYS
        ]
        rows.append(
            RetentionRowOut(
                period=period,
                young=_pass_rate(young),
                mature=_pass_rate(mature),
                total=_pass_rate(subset),
                young_count=len(young),
                mature_count=len(mature),
                count=len(subset),
            )
        )
    return RetentionOut(rows=rows, threshold_days=MATURE_THRESHOLD_DAYS)


def _pass_rate(logs: Sequence[ReviewLogRecord]) -> float | None:
    if not logs:
        return None
    passed = sum(1 for log in logs if log.rating != 1)
    return passed / len(logs)


def _hourly(
    logs: Sequence[ReviewLogRecord],
    today: date,
    window: ShortWindow,
) -> HourlyBreakdownOut:
    start = _window_start(window, today, logs)
    selected = [log for log in logs if start <= log.study_day <= today]
    counts = [0] * 24
    passed = [0] * 24
    for log in selected:
        local = log.review_time + timedelta(minutes=log.utc_offset_minutes)
        hour = local.hour
        counts[hour] += 1
        if log.rating != 1:
            passed[hour] += 1
    points = [
        HourlyPointOut(
            hour=hour,
            reviews=counts[hour],
            passed=passed[hour],
            success_rate=(passed[hour] / counts[hour] if counts[hour] else None),
        )
        for hour in range(24)
    ]
    total = len(selected)
    total_passed = sum(passed)
    return HourlyBreakdownOut(
        points=points,
        total=total,
        passed=total_passed,
        success_rate=(total_passed / total if total else None),
    )


def _button_category(log: ReviewLogRecord) -> str:
    if log.state_before in (0, 1, 3):
        return "learning"
    return "young" if log.elapsed_study_days < MATURE_THRESHOLD_DAYS else "mature"


def _answer_buttons(
    logs: Sequence[ReviewLogRecord],
    today: date,
    window: ShortWindow,
) -> AnswerButtonsOut:
    start = _window_start(window, today, logs)
    categories = {
        "learning": Counter[int](),
        "young": Counter[int](),
        "mature": Counter[int](),
    }
    labels = {"learning": "Learning", "young": "Young", "mature": "Mature"}
    selected = [log for log in logs if start <= log.study_day <= today]
    for log in selected:
        categories[_button_category(log)][log.rating] += 1
    output = [
        AnswerButtonCategoryOut(
            key=key,
            label=labels[key],
            again=categories[key][1],
            hard=categories[key][2],
            good=categories[key][3],
            easy=categories[key][4],
            total=sum(categories[key].values()),
        )
        for key in ("learning", "young", "mature")
    ]
    return AnswerButtonsOut(categories=output, total=len(selected))


def _added(
    rows: Sequence[StatisticsCard],
    today: date,
    window: TimedWindow,
) -> AddedOut:
    start = (
        min((row.created_day for row in rows), default=today)
        if window == "all"
        else today - timedelta(days=HISTORY_DAYS[window] - 1)
    )
    selected = [row for row in rows if start <= row.created_day <= today]
    ranges = _bucket_ranges(
        start,
        today,
        window,
        all_history=window == "all",
    )
    starts = [bucket_start for bucket_start, _ in ranges]
    counts = [0] * len(ranges)
    for row in selected:
        index = bisect_right(starts, row.created_day) - 1
        if index < 0:
            continue
        counts[index] += 1
    buckets: list[AddedBucketOut] = [
        AddedBucketOut(
            label=label,
            start_day=bucket_start,
            count=counts[index],
        )
        for index, (bucket_start, label) in enumerate(ranges)
    ]
    return AddedOut(buckets=buckets, total=len(selected))


__all__ = ["GraphicsStatisticsService"]
