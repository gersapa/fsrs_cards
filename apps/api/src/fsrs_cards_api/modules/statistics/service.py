"""Build the Anki-style graphics statistics report from read-only data."""

from __future__ import annotations

import threading
from bisect import bisect_right
from collections import Counter, OrderedDict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from math import ceil, fsum
from uuid import UUID

from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.errors import PresetNotFound
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import DeckNotFound
from fsrs_cards_api.modules.content.models import Deck, StatisticsCard
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.statistics.models import (
    ELAPSED_MATURE,
    ELAPSED_YOUNG,
    MATURE_THRESHOLD_DAYS,
    STEPS_KEY_BY_GROUP,
    SUPERMATURE_THRESHOLD_DAYS,
    GraphicsStatsOptions,
    HistogramRange,
    HistoryWindow,
    ReviewBucket,
    ReviewsMeasure,
    ShortWindow,
    StatisticsRepository,
    StepsCurve,
    StepsStatsOptions,
    TimedWindow,
    group_logs_into_buckets,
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
    StepsLearningOut,
    StepsRelearningOut,
    StepsRetentionRowOut,
    StepsStatsOut,
    StepsStatsRowOut,
    StepsSummaryOut,
    StepsTodayColumnOut,
    TodayStatsOut,
)
from fsrs_cards_api.modules.statistics.steps import (
    StepsAnalysis,
    StepsRetentionRow,
    StepsSummary,
    StepsTodayCell,
    analyse_steps,
    build_activity_sections,
    build_summary,
    decay_for_parameters,
    recommend_steps,
)
from fsrs_cards_api.shared.generation import library_generation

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
STEPS_RANGE_DAYS = {"1m": 30, "1y": 365}
STEPS_CACHE_SIZE = 16
# The Today and true-retention tables look back one year at most; the summary
# reads all-time review time and the cards' current memory states.
STEPS_CONTEXT_DAYS = 364


@dataclass(frozen=True, slots=True)
class _StepsContext:
    today_table: tuple[StepsTodayCell, ...]
    retention: tuple[StepsRetentionRow, ...]
    summary: StepsSummary
OVERVIEW_HEATMAP_DAYS = 365
# The Overview reads the last 12 months unless the caller explicitly asks for
# the full review history. The heatmap stays a rolling 12 months either way.
OVERVIEW_WINDOW_DAYS = 365
OVERVIEW_CACHE_SIZE = 16

# FSRS-6's default decay term if a stored parameter list is unexpectedly short.
DEFAULT_DECAY = 0.1542


class GraphicsStatisticsService:
    def __init__(
        self,
        content: ContentService,
        repository: StatisticsRepository,
        clock: Clock,
        *,
        engine: StepsCurve,
    ) -> None:
        self._content = content
        self._repository = repository
        self._clock = clock
        self._engine = engine
        # Built overviews keyed by scope, window, and library generation. Every
        # commit bumps the generation, so a write invalidates the entry without
        # the service tracking tables. Read-only requests never commit.
        self._overview_cache: OrderedDict[
            tuple[UserId, UUID | None, str, bool, date, int], OverviewStatsOut
        ] = OrderedDict()
        self._overview_lock = threading.Lock()
        # Steps Stats caches the fitted analysis (not the recommendation), so
        # editing desired retention only re-runs the cheap inverse search. The
        # Today/Retention/Summary context is cached separately because it does
        # not depend on the Steps range.
        self._steps_cache: OrderedDict[
            tuple[UserId, str, UUID | None, str, date, int], StepsAnalysis
        ] = OrderedDict()
        self._steps_context_cache: OrderedDict[
            tuple[UserId, str, UUID | None, date, int], _StepsContext
        ] = OrderedDict()
        self._steps_lock = threading.Lock()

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
        note_ids = {row.note_id for row in rows}
        filtered_scope = options.deck_id is not None or options.search != ""
        since_day = _graphics_since_day(options, today)
        buckets = self._graphics_buckets(
            user_id,
            note_ids=note_ids,
            filtered_scope=filtered_scope,
            since_day=since_day,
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
            today_stats=_today(buckets, today),
            future_due=_future_due(rows, today, options.future_window),
            calendar=_calendar(buckets, today, options.history),
            reviews=_reviews(
                buckets, today, options.reviews_window, options.reviews_measure
            ),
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
            retention=_retention(buckets, today),
            hourly_breakdown=_hourly(buckets, today, options.hourly_window),
            answer_buttons=_answer_buttons(
                buckets, today, options.buttons_window
            ),
            added=_added(rows, today, options.added_window),
        )

    def _graphics_buckets(
        self,
        user_id: UserId,
        *,
        note_ids: set[UUID],
        filtered_scope: bool,
        since_day: date | None,
    ) -> Sequence[ReviewBucket]:
        """Exact review aggregates for the graphics report.

        Deck and query scopes need per-note filtering and use the raw log. The
        scope resolves through the note, so history recorded before a
        note-type change keeps counting. The unscoped case reads the
        precomputed projection and subtracts the grouped history of notes that
        are no longer in the collection.
        """
        if not filtered_scope:
            return self._unscoped_buckets(user_id, since_day)
        return group_logs_into_buckets(
            self._repository.list_review_logs_for_notes(
                user_id,
                note_ids,
                since_day=since_day,
            )
        )

    def _unscoped_buckets(
        self,
        user_id: UserId,
        since_day: date | None,
    ) -> Sequence[ReviewBucket]:
        """Projection aggregates minus history for soft-deleted content.

        When the stored rule version does not match this build, the projection
        describes rules that no longer apply, so the exact raw log is used
        until ``scripts/recompute_statistics.py`` rebuilds it.
        """
        if not self._repository.projection_is_current(user_id):
            return group_logs_into_buckets(
                self._repository.list_review_logs(
                    user_id,
                    None,
                    since_day=since_day,
                )
            )
        projection = self._repository.list_review_buckets(
            user_id,
            since_day=since_day,
        )
        deleted = self._repository.list_deleted_review_buckets(
            user_id,
            since_day=since_day,
        )
        if not deleted:
            return projection
        return _subtract_buckets(projection, deleted)

    def overview(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None = None,
        query: str = "",
        all_time: bool = False,
    ) -> OverviewStatsOut:
        """Build the overview used by the Overview panel widgets.

        With no scope it covers the whole collection; with a deck it covers that
        deck and its descendants; with a Browser query it covers every matching
        card. The figures mirror Anki's main window: today's reviews and time,
        the New/Learn/Review/Due/Total counters, study time totals, and a
        one-year review heatmap with streak and consistency summaries.

        Review history is bounded to the last 12 months by default. Passing
        ``all_time=True`` loads the full history; the heatmap itself stays a
        rolling 12 months. Results are cached per scope and library generation.
        """
        query = query.strip()
        now = self._clock.now_utc()
        settings = self._content.get_settings(user_id)
        study_day = settings.calendar.study_day(now)
        today = study_day.value
        generation = library_generation()
        cache_key = (user_id, deck_id, query, all_time, today, generation)
        with self._overview_lock:
            cached = self._overview_cache.get(cache_key)
            if cached is not None:
                self._overview_cache.move_to_end(cache_key)
                return cached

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
        since_day = (
            None if all_time else today - timedelta(days=OVERVIEW_WINDOW_DAYS)
        )
        buckets: Sequence[ReviewBucket]
        if deck_id is None and not query:
            buckets = self._unscoped_buckets(user_id, since_day)
        else:
            note_ids = {row.note_id for row in rows}
            buckets = group_logs_into_buckets(
                self._repository.list_review_logs_for_notes(
                    user_id,
                    note_ids,
                    since_day=since_day,
                )
            )
        if deck_id is None and query:
            matched_deck_ids = {row.deck_id for row in rows}
            scoped_decks = tuple(
                deck for deck in decks if deck.id in matched_deck_ids
            )

        today_buckets = [
            bucket for bucket in buckets if bucket.study_day == today
        ]
        studied_cards = sum(bucket.count for bucket in today_buckets)
        studied_time_ms = sum(bucket.duration_ms for bucket in today_buckets)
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
        result = OverviewStatsOut(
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
            total_time_ms=sum(bucket.duration_ms for bucket in buckets),
            past_week_time_ms=sum(
                bucket.duration_ms
                for bucket in buckets
                if bucket.study_day >= week_start
            ),
            heatmap=_overview_heatmap(buckets, today),
        )
        # A commit during the build makes this entry unreachable under the
        # captured generation; skip caching it rather than pinning stale data.
        if library_generation() == generation:
            with self._overview_lock:
                self._overview_cache[cache_key] = result
                self._overview_cache.move_to_end(cache_key)
                while len(self._overview_cache) > OVERVIEW_CACHE_SIZE:
                    self._overview_cache.popitem(last=False)
        return result

    def steps_stats(
        self,
        user_id: UserId,
        options: StepsStatsOptions,
    ) -> StepsStatsOut:
        """FSRS Stats for one preset or the whole collection.

        Preset scope follows the card's current ``preset_id`` (what the
        scheduler reads). Collection scope pools every card and uses the
        default preset's parameters and desired retention as the basis, since
        the fit needs one decay. The fitted analysis is cached per
        scope/range/day/generation; the Today/Retention/Summary context is
        cached separately because it does not depend on the Steps range.
        """
        now = self._clock.now_utc()
        settings = self._content.get_settings(user_id)
        today = settings.calendar.study_day(now).value
        presets = tuple(self._content.list_presets(user_id))
        preset_by_id = {UUID(str(preset.id)): preset for preset in presets}

        basis: SchedulingPreset | None
        if options.scope == "preset":
            if options.preset_id is None:
                raise PresetNotFound(UUID(int=0))
            preset = preset_by_id.get(options.preset_id)
            if preset is None:
                raise PresetNotFound(options.preset_id)
            scope_preset_id: UUID | None = options.preset_id
            basis = preset
            preset_name = preset.name
        else:
            scope_preset_id = None
            default_id = UUID(str(self._content.default_preset_id(user_id)))
            basis = preset_by_id.get(default_id)
            if basis is None:
                raise PresetNotFound(default_id)
            preset_name = "All presets"

        desired_retention = (
            options.desired_retention
            if options.desired_retention is not None
            else basis.scheduler.desired_retention
        )
        decay = decay_for_parameters(basis.scheduler.parameters)
        since_day = (
            None
            if options.range == "all"
            else today - timedelta(days=STEPS_RANGE_DAYS[options.range])
        )
        generation = library_generation()
        cache_key = (
            user_id,
            options.scope,
            scope_preset_id,
            options.range,
            today,
            generation,
        )
        with self._steps_lock:
            analysis = self._steps_cache.get(cache_key)
            if analysis is not None:
                self._steps_cache.move_to_end(cache_key)
        if analysis is None:
            samples = self._repository.list_steps_samples(
                user_id,
                scope_preset_id,
                since_day=since_day,
            )
            analysis = analyse_steps(samples, self._engine, decay)
            if library_generation() == generation:
                with self._steps_lock:
                    self._steps_cache[cache_key] = analysis
                    self._steps_cache.move_to_end(cache_key)
                    while len(self._steps_cache) > STEPS_CACHE_SIZE:
                        self._steps_cache.popitem(last=False)

        context_key = (
            user_id,
            options.scope,
            scope_preset_id,
            today,
            generation,
        )
        with self._steps_lock:
            context = self._steps_context_cache.get(context_key)
            if context is not None:
                self._steps_context_cache.move_to_end(context_key)
        if context is None:
            context_start = today - timedelta(days=STEPS_CONTEXT_DAYS)
            activity = self._repository.list_steps_activity(
                user_id,
                scope_preset_id,
                since_day=context_start,
            )
            transitions = self._repository.list_steps_daily_transitions(
                user_id,
                scope_preset_id,
                since_day=context_start,
            )
            today_table, retention = build_activity_sections(
                activity,
                transitions,
                today,
            )
            summary_cards = self._repository.list_steps_summary_cards(
                user_id,
                scope_preset_id,
            )
            summary = build_summary(
                summary_cards,
                self._repository.steps_review_time_ms(
                    user_id,
                    scope_preset_id,
                ),
                {
                    preset_id: preset.scheduler.parameters
                    for preset_id, preset in preset_by_id.items()
                },
                now,
                self._engine,
                decay,
            )
            context = _StepsContext(
                today_table=today_table,
                retention=retention,
                summary=summary,
            )
            if library_generation() == generation:
                with self._steps_lock:
                    self._steps_context_cache[context_key] = context
                    self._steps_context_cache.move_to_end(context_key)
                    while len(self._steps_context_cache) > STEPS_CACHE_SIZE:
                        self._steps_context_cache.popitem(last=False)

        recommendations = recommend_steps(
            analysis,
            desired_retention,
            self._engine,
            decay,
        )
        return StepsStatsOut(
            generated_at=now,
            today=today,
            since_day=since_day,
            scope=options.scope,
            preset_id=scope_preset_id,
            preset_name=preset_name,
            basis_preset_name=basis.name,
            desired_retention=desired_retention,
            range=options.range,
            supermature_threshold_days=SUPERMATURE_THRESHOLD_DAYS,
            rows=[
                StepsStatsRowOut(
                    key=STEPS_KEY_BY_GROUP[row.group],
                    count=row.count,
                    available=row.available,
                    delay_q1_seconds=row.delay_q1_seconds,
                    delay_q2_seconds=row.delay_q2_seconds,
                    delay_q3_seconds=row.delay_q3_seconds,
                    r1=row.r1,
                    r2=row.r2,
                    r3=row.r3,
                    r4=row.r4,
                    retention=row.retention,
                    stability_seconds=row.stability_seconds,
                )
                for row in analysis.rows
            ],
            learning=StepsLearningOut(
                status=recommendations.learning.status,
                steps_seconds=list(recommendations.learning.steps_seconds),
            ),
            relearning=StepsRelearningOut(
                status=recommendations.relearning.status,
                step_seconds=recommendations.relearning.step_seconds,
            ),
            today_table=[
                StepsTodayColumnOut(
                    key=cell.key,
                    true_retention=cell.true_retention,
                    supermature_rate=cell.supermature_rate,
                    passed_reviews=cell.passed_reviews,
                    flunked_reviews=cell.flunked_reviews,
                    new_cards_learned=cell.new_cards_learned,
                    cards_relearned=cell.cards_relearned,
                )
                for cell in context.today_table
            ],
            retention=[
                StepsRetentionRowOut(
                    key=row.key,
                    young_passed=row.young_passed,
                    young_failed=row.young_failed,
                    young=row.young,
                    mature_passed=row.mature_passed,
                    mature_failed=row.mature_failed,
                    mature=row.mature,
                    total_passed=row.total_passed,
                    total_failed=row.total_failed,
                    total=row.total,
                    learned=row.learned,
                    relearned=row.relearned,
                )
                for row in context.retention
            ],
            summary=StepsSummaryOut(
                studied_cards=context.summary.studied_cards,
                total_review_time_seconds=(
                    context.summary.total_review_time_seconds
                ),
                knowledge_acquisition_rate=(
                    context.summary.knowledge_acquisition_rate
                ),
            ),
        )


# -- Overview --------------------------------------------------------------


def _subtract_buckets(
    projection: Sequence[ReviewBucket],
    deleted: Sequence[ReviewBucket],
) -> tuple[ReviewBucket, ...]:
    """Subtract soft-deleted history from the projection exactly.

    Buckets share one dimension tuple, and the projection is the exact sum of
    every stored log, so subtracting the deleted logs grouped the same way
    leaves the same rows the raw active-log path would produce.
    """
    totals: dict[tuple[date, int, int, int, int], list[int]] = {}
    for bucket in projection:
        totals[bucket.key] = [bucket.count, bucket.duration_ms]
    for bucket in deleted:
        entry = totals.get(bucket.key)
        if entry is None:
            continue
        entry[0] -= bucket.count
        entry[1] -= bucket.duration_ms
    return tuple(
        ReviewBucket(
            study_day=key[0],
            hour=key[1],
            rating=key[2],
            state_before=key[3],
            elapsed_bucket=key[4],
            count=entry[0],
            duration_ms=entry[1],
        )
        for key, entry in sorted(totals.items())
        if entry[0] > 0
    )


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
    buckets: Sequence[ReviewBucket],
    today: date,
) -> OverviewHeatmapOut:
    start = today - timedelta(days=OVERVIEW_HEATMAP_DAYS - 1)
    counts: Counter[date] = Counter()
    for bucket in buckets:
        if start <= bucket.study_day <= today:
            counts[bucket.study_day] += bucket.count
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


def _review_category(bucket: ReviewBucket) -> str:
    if bucket.state_before in (0, 1):
        return "learning"
    if bucket.state_before == 3:
        return "relearning"
    return "young" if bucket.elapsed_bucket < ELAPSED_MATURE else "mature"


def _graphics_since_day(
    options: GraphicsStatsOptions,
    today: date,
) -> date | None:
    if options.history == "all" or options.reviews_window == "all":
        return None
    days = max(365, HISTORY_DAYS.get(options.reviews_window, 0))
    return today - timedelta(days=days)


def _today(
    buckets: Sequence[ReviewBucket], today: date
) -> TodayStatsOut:
    counts: Counter[str] = Counter()
    time_ms: Counter[str] = Counter()
    for bucket in buckets:
        if bucket.study_day != today:
            continue
        key = _review_category(bucket)
        counts[key] += bucket.count
        time_ms[key] += bucket.duration_ms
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
    buckets: Sequence[ReviewBucket],
    today: date,
    history: HistoryWindow,
) -> CalendarOut:
    if history == "12m":
        start = today - timedelta(days=364)
    else:
        start = min(
            (bucket.study_day for bucket in buckets),
            default=today,
        )
    counts: Counter[date] = Counter()
    for bucket in buckets:
        if start <= bucket.study_day <= today:
            counts[bucket.study_day] += bucket.count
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
    buckets: Sequence[ReviewBucket],
) -> date:
    if window == "all":
        return min(
            (bucket.study_day for bucket in buckets),
            default=today,
        )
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
    buckets: Sequence[ReviewBucket],
    today: date,
    window: TimedWindow,
    measure: ReviewsMeasure,
) -> ReviewsOut:
    start = _window_start(window, today, buckets)
    selected = [
        bucket for bucket in buckets if start <= bucket.study_day <= today
    ]
    ranges = _bucket_ranges(
        start,
        today,
        window,
        all_history=window == "all",
    )
    # Buckets are contiguous and sorted, so one pass over the aggregates
    # assigns each to its bucket instead of rescanning per bucket.
    starts = [bucket_start for bucket_start, _ in ranges]
    reviews = [0] * len(ranges)
    time_ms = [0] * len(ranges)
    for bucket in selected:
        index = bisect_right(starts, bucket.study_day) - 1
        if index < 0:
            continue
        reviews[index] += bucket.count
        time_ms[index] += bucket.duration_ms
    buckets_out: list[ReviewsBucketOut] = [
        ReviewsBucketOut(
            label=label,
            start_day=bucket_start,
            reviews=reviews[index],
            time_ms=time_ms[index],
        )
        for index, (bucket_start, label) in enumerate(ranges)
    ]
    return ReviewsOut(
        buckets=buckets_out,
        total_reviews=sum(bucket.count for bucket in selected),
        total_time_ms=sum(bucket.duration_ms for bucket in selected),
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
    """Compose the current cards, keeping buried cards in the pie.

    Suspended cards stay out of the state slices (the toggle can show them as
    one separate slice). Buried cards stay in their state slices by default;
    ``buried_slices`` carries their distribution so the same toggle can pull
    them out into a separate Buried slice without double counting.
    """
    suspended = [row for row in rows if row.suspended]
    buried = [row for row in rows if row.buried and not row.suspended]
    visible = [row for row in rows if not row.suspended]
    counts = Counter(_card_category(row) for row in visible)
    buried_counts = Counter(_card_category(row) for row in buried)
    total = len(visible)
    labels = {
        "new": "New",
        "learning": "Learning",
        "relearning": "Relearning",
        "young": "Young",
        "mature": "Mature",
    }

    def slices(
        source: Counter[str],
        denominator: int,
    ) -> list[CardCountSliceOut]:
        return [
            CardCountSliceOut(
                key=key,
                label=labels[key],
                count=source[key],
                percentage=(
                    source[key] / denominator * 100 if denominator else 0.0
                ),
            )
            for key in ("new", "learning", "relearning", "young", "mature")
        ]

    return CardCountsOut(
        slices=slices(counts, total),
        buried_slices=slices(buried_counts, len(rows)),
        suspended=len(suspended),
        buried=len(buried),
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
    buckets: Sequence[ReviewBucket],
    today: date,
) -> RetentionOut:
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
        young_count = 0
        young_passed = 0
        mature_count = 0
        mature_passed = 0
        total_count = 0
        total_passed = 0
        for bucket in buckets:
            if bucket.state_before != 2:
                continue
            if bucket.elapsed_bucket < ELAPSED_YOUNG:
                continue
            if not (start <= bucket.study_day <= end):
                continue
            passed = bucket.count if bucket.rating != 1 else 0
            total_count += bucket.count
            total_passed += passed
            if bucket.elapsed_bucket == ELAPSED_MATURE:
                mature_count += bucket.count
                mature_passed += passed
            else:
                young_count += bucket.count
                young_passed += passed
        rows.append(
            RetentionRowOut(
                period=period,
                young=(young_passed / young_count if young_count else None),
                mature=(
                    mature_passed / mature_count if mature_count else None
                ),
                total=(total_passed / total_count if total_count else None),
                young_count=young_count,
                mature_count=mature_count,
                count=total_count,
            )
        )
    return RetentionOut(rows=rows, threshold_days=MATURE_THRESHOLD_DAYS)


def _hourly(
    buckets: Sequence[ReviewBucket],
    today: date,
    window: ShortWindow,
) -> HourlyBreakdownOut:
    start = _window_start(window, today, buckets)
    counts = [0] * 24
    passed = [0] * 24
    total = 0
    for bucket in buckets:
        if not (start <= bucket.study_day <= today):
            continue
        counts[bucket.hour] += bucket.count
        total += bucket.count
        if bucket.rating != 1:
            passed[bucket.hour] += bucket.count
    points = [
        HourlyPointOut(
            hour=hour,
            reviews=counts[hour],
            passed=passed[hour],
            success_rate=(passed[hour] / counts[hour] if counts[hour] else None),
        )
        for hour in range(24)
    ]
    total_passed = sum(passed)
    return HourlyBreakdownOut(
        points=points,
        total=total,
        passed=total_passed,
        success_rate=(total_passed / total if total else None),
    )


def _button_category(bucket: ReviewBucket) -> str:
    if bucket.state_before in (0, 1, 3):
        return "learning"
    return "young" if bucket.elapsed_bucket < ELAPSED_MATURE else "mature"


def _answer_buttons(
    buckets: Sequence[ReviewBucket],
    today: date,
    window: ShortWindow,
) -> AnswerButtonsOut:
    start = _window_start(window, today, buckets)
    categories = {
        "learning": Counter[int](),
        "young": Counter[int](),
        "mature": Counter[int](),
    }
    labels = {"learning": "Learning", "young": "Young", "mature": "Mature"}
    total = 0
    for bucket in buckets:
        if not (start <= bucket.study_day <= today):
            continue
        categories[_button_category(bucket)][bucket.rating] += bucket.count
        total += bucket.count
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
    return AnswerButtonsOut(categories=output, total=total)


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
