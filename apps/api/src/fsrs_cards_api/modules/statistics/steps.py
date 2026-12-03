"""Steps Stats: short-term quantiles, curve fit, and step recommendations.

The output semantics follow ``fsrs4anki-helper``'s ``steps.py``/``stats.py``.
The only FSRS call is ``curve.retrievability_at_seconds`` -- fitting and the
recommendation inverse are numerical searches over that public primitive, so
no FSRS formula is reimplemented here.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal
from uuid import UUID

from .models import (
    STEPS_AGAIN,
    STEPS_AGAIN_THEN_GOOD,
    STEPS_ELAPSED_MATURE,
    STEPS_ELAPSED_SUPERMATURE,
    STEPS_ELAPSED_YOUNG,
    STEPS_GOOD,
    STEPS_HARD,
    STEPS_LAPSE,
    STEPS_RENDER_ORDER,
    StepsActivityBucket,
    StepsCurve,
    StepsDailyTransitions,
    StepsSampleRecord,
    StepsSummaryCard,
)

DEFAULT_DECAY = 0.1542
FIT_LOW_SECONDS = 1.0
FIT_HIGH_SECONDS = 86400.0 * 30
FIT_TOLERANCE_SECONDS = 0.1
STEP_CUTOFF_SECONDS = 86400.0 / 2
STEP_SEARCH_TOLERANCE_SECONDS = 0.05
MIN_RECOMMENDATION_SAMPLES = 100
MIN_VISIBLE_SAMPLES = 4
FORCED_STABILITY_SECONDS = 86400
_U32_MAX = 2**32 - 1
_EPSILON = 1e-15

LearningStatus = Literal["insufficient", "single", "two", "blank"]
RelearningStatus = Literal["insufficient", "not_needed", "recommended"]


@dataclass(frozen=True, slots=True)
class BucketStats:
    group: int
    count: int
    available: bool
    delay_q1_seconds: int | None
    delay_q2_seconds: int | None
    delay_q3_seconds: int | None
    r1: float | None
    r2: float | None
    r3: float | None
    r4: float | None
    retention: float | None
    stability_seconds: int | None
    recommendation_stability_seconds: float


@dataclass(frozen=True, slots=True)
class StepsAnalysis:
    rows: tuple[BucketStats, ...]

    @property
    def any_available(self) -> bool:
        return any(row.available for row in self.rows)

    def row(self, group: int) -> BucketStats:
        return next(row for row in self.rows if row.group == group)


@dataclass(frozen=True, slots=True)
class LearningRecommendation:
    status: LearningStatus
    steps_seconds: tuple[float, ...]


@dataclass(frozen=True, slots=True)
class RelearningRecommendation:
    status: RelearningStatus
    step_seconds: float | None


@dataclass(frozen=True, slots=True)
class StepsRecommendations:
    learning: LearningRecommendation
    relearning: RelearningRecommendation


def decay_for_parameters(parameters: Sequence[float] | None) -> float:
    """The preset's negative FSRS-6 decay, with the default as a fallback."""

    if parameters:
        decay = -float(parameters[-1])
        if math.isfinite(decay) and decay < 0:
            return decay
    return -DEFAULT_DECAY


def _predict(
    curve: StepsCurve,
    stability_seconds: float,
    delay_seconds: float,
    decay: float,
) -> float:
    seconds = max(0, min(_U32_MAX, int(round(delay_seconds))))
    value = curve.retrievability_at_seconds(
        stability_seconds / 86400.0,
        seconds,
        decay,
    )
    return min(1.0 - _EPSILON, max(_EPSILON, value))


def _loss(
    curve: StepsCurve,
    points: Sequence[tuple[float, int]],
    stability_seconds: float,
    decay: float,
) -> float:
    total = 0.0
    for delay, recall in points:
        predicted = _predict(curve, stability_seconds, delay, decay)
        total -= math.log(predicted if recall else 1.0 - predicted)
    return total


def fit_stability(
    points: Sequence[tuple[float, int]],
    curve: StepsCurve,
    decay: float,
) -> float:
    """Ternary-search the stability that minimizes the recall log loss."""

    low = FIT_LOW_SECONDS
    high = FIT_HIGH_SECONDS
    while high - low > FIT_TOLERANCE_SECONDS:
        left = low + (high - low) / 3
        right = high - (high - low) / 3
        if _loss(curve, points, left, decay) < _loss(curve, points, right, decay):
            high = right
        else:
            low = left
    return (low + high) / 2


def _quartile(delays: Sequence[float], index: int, n: int, divisor: int) -> float:
    if n % divisor:
        return delays[index]
    return (delays[index - 1] + delays[index]) / 2


def _mean(values: Sequence[int]) -> float | None:
    return sum(values) / len(values) if values else None


def _trim_outliers(
    points: Sequence[tuple[float, int]],
    delay_q1: int,
    delay_q3: int,
) -> Sequence[tuple[float, int]]:
    if len(points) < 250:
        return points
    iqr = delay_q3 - delay_q1
    lower = delay_q1 - 1.5 * iqr
    upper = delay_q3 + 1.5 * iqr
    return [point for point in points if lower <= point[0] <= upper]


def analyse_bucket(
    group: int,
    samples: Sequence[StepsSampleRecord],
    curve: StepsCurve,
    decay: float,
) -> BucketStats:
    points = sorted((sample.delay_seconds, sample.recall) for sample in samples)
    n = len(points)
    if n < MIN_VISIBLE_SAMPLES:
        return BucketStats(
            group=group,
            count=n,
            available=False,
            delay_q1_seconds=None,
            delay_q2_seconds=None,
            delay_q3_seconds=None,
            r1=None,
            r2=None,
            r3=None,
            r4=None,
            retention=None,
            stability_seconds=None,
            recommendation_stability_seconds=FORCED_STABILITY_SECONDS,
        )

    delays = [point[0] for point in points]
    recalls = [point[1] for point in points]
    q1 = n // 4
    q2 = n // 2
    q3 = 3 * n // 4
    delay_q1 = round(_quartile(delays, q1, n, 4))
    delay_q2 = round(_quartile(delays, q2, n, 2))
    delay_q3 = round(_quartile(delays, q3, n, 4))
    r1 = _mean(recalls[:q1])
    r2 = _mean(recalls[q1:q2])
    r3 = _mean(recalls[q2:q3])
    r4 = _mean(recalls[q3:])
    retention = sum(recalls) / n
    stability = round(
        fit_stability(
            _trim_outliers(points, delay_q1, delay_q3),
            curve,
            decay,
        )
    )
    # The add-on intends to suppress recommendations when every sample was
    # recalled or every sample was failed; its formatted-string comparison never
    # fires, so implement the intent here.
    recommendation_stability = (
        FORCED_STABILITY_SECONDS if retention in (0.0, 1.0) else float(stability)
    )
    return BucketStats(
        group=group,
        count=n,
        available=True,
        delay_q1_seconds=delay_q1,
        delay_q2_seconds=delay_q2,
        delay_q3_seconds=delay_q3,
        r1=r1,
        r2=r2,
        r3=r3,
        r4=r4,
        retention=retention,
        stability_seconds=stability,
        recommendation_stability_seconds=recommendation_stability,
    )


def analyse_steps(
    samples: Sequence[StepsSampleRecord],
    curve: StepsCurve,
    decay: float,
) -> StepsAnalysis:
    grouped: dict[int, list[StepsSampleRecord]] = {group: [] for group in STEPS_RENDER_ORDER}
    for sample in samples:
        grouped.setdefault(sample.group, []).append(sample)
    return StepsAnalysis(
        rows=tuple(
            analyse_bucket(group, grouped[group], curve, decay)
            for group in STEPS_RENDER_ORDER
        )
    )


def _step_for(
    stability_seconds: float,
    desired_retention: float,
    curve: StepsCurve,
    decay: float,
) -> float | None:
    """Invert the curve numerically: the delay whose recall is ``dr``."""

    if not math.isfinite(stability_seconds) or stability_seconds <= 0:
        return None
    stability_days = stability_seconds / 86400.0
    cutoff = int(STEP_CUTOFF_SECONDS)
    if curve.retrievability_at_seconds(stability_days, cutoff, decay) > desired_retention:
        return None
    low = 0.0
    high = STEP_CUTOFF_SECONDS
    while high - low > STEP_SEARCH_TOLERANCE_SECONDS:
        middle = (low + high) / 2
        seconds = max(0, min(_U32_MAX, int(round(middle))))
        if (
            curve.retrievability_at_seconds(stability_days, seconds, decay)
            > desired_retention
        ):
            low = middle
        else:
            high = middle
    step = (low + high) / 2
    if step >= STEP_CUTOFF_SECONDS:
        return None
    return max(1.0, step)


def recommend_steps(
    analysis: StepsAnalysis,
    desired_retention: float,
    curve: StepsCurve,
    decay: float,
) -> StepsRecommendations:
    again = analysis.row(STEPS_AGAIN)
    hard = analysis.row(STEPS_HARD)
    good = analysis.row(STEPS_GOOD)
    again_then_good = analysis.row(STEPS_AGAIN_THEN_GOOD)
    lapse = analysis.row(STEPS_LAPSE)

    if again.count < MIN_RECOMMENDATION_SAMPLES:
        learning = LearningRecommendation("insufficient", ())
    else:
        first = _step_for(
            again.recommendation_stability_seconds,
            desired_retention,
            curve,
            decay,
        )
        candidates: list[float] = []
        if hard.count >= MIN_RECOMMENDATION_SAMPLES:
            candidates.append(
                2 * hard.recommendation_stability_seconds
                - again.recommendation_stability_seconds
            )
        if good.count >= MIN_RECOMMENDATION_SAMPLES:
            candidates.append(good.recommendation_stability_seconds)
        if again_then_good.count >= MIN_RECOMMENDATION_SAMPLES:
            candidates.append(again_then_good.recommendation_stability_seconds)
        second = (
            _step_for(
                max(min(candidates), again.recommendation_stability_seconds),
                desired_retention,
                curve,
                decay,
            )
            if candidates
            else None
        )
        second_count = (
            hard.count + good.count + again_then_good.count
        ) / 3
        if second_count < MIN_RECOMMENDATION_SAMPLES:
            learning = LearningRecommendation(
                "single",
                (first,) if first is not None else (),
            )
        elif first is None and second is None:
            learning = LearningRecommendation("blank", ())
        else:
            learning = LearningRecommendation(
                "two",
                tuple(step for step in (first, second) if step is not None),
            )

    if lapse.count < MIN_RECOMMENDATION_SAMPLES:
        relearning = RelearningRecommendation("insufficient", None)
    else:
        step = _step_for(
            lapse.recommendation_stability_seconds,
            desired_retention,
            curve,
            decay,
        )
        relearning = (
            RelearningRecommendation("not_needed", None)
            if step is None
            else RelearningRecommendation("recommended", step)
        )

    return StepsRecommendations(learning=learning, relearning=relearning)


StepsTodayKey = Literal["past-day", "past-week", "past-month"]
StepsRetentionKey = Literal["today", "yesterday", "last-week", "last-year"]


@dataclass(frozen=True, slots=True)
class StepsTodayCell:
    key: StepsTodayKey
    true_retention: float | None
    supermature_rate: float | None
    passed_reviews: int
    flunked_reviews: int
    new_cards_learned: int
    cards_relearned: int


@dataclass(frozen=True, slots=True)
class StepsRetentionRow:
    key: StepsRetentionKey
    young_passed: int
    young_failed: int
    young: float | None
    mature_passed: int
    mature_failed: int
    mature: float | None
    total_passed: int
    total_failed: int
    total: float | None
    learned: int
    relearned: int


@dataclass(frozen=True, slots=True)
class StepsSummary:
    studied_cards: int
    total_review_time_seconds: float
    knowledge_acquisition_rate: float | None


def _rate(passed: int, failed: int) -> float | None:
    total = passed + failed
    return passed / total if total else None


def _retention_counts(
    activity: Sequence[StepsActivityBucket],
    start: date,
    end: date,
) -> tuple[int, int, int, int]:
    """Young and mature pass/fail counts for review-state logs in a window."""

    young_passed = young_failed = mature_passed = mature_failed = 0
    for bucket in activity:
        if bucket.state_before != 2:
            continue
        if bucket.elapsed_bucket not in (
            STEPS_ELAPSED_YOUNG,
            STEPS_ELAPSED_MATURE,
            STEPS_ELAPSED_SUPERMATURE,
        ):
            continue
        if not (start <= bucket.study_day <= end):
            continue
        passed = bucket.count if bucket.rating != 1 else 0
        if bucket.elapsed_bucket == STEPS_ELAPSED_YOUNG:
            young_passed += passed
            young_failed += bucket.count - passed
        else:
            mature_passed += passed
            mature_failed += bucket.count - passed
    return young_passed, young_failed, mature_passed, mature_failed


def _supermature_counts(
    activity: Sequence[StepsActivityBucket],
    start: date,
    end: date,
) -> tuple[int, int]:
    passed = failed = 0
    for bucket in activity:
        if bucket.state_before != 2:
            continue
        if bucket.elapsed_bucket != STEPS_ELAPSED_SUPERMATURE:
            continue
        if not (start <= bucket.study_day <= end):
            continue
        if bucket.rating == 1:
            failed += bucket.count
        else:
            passed += bucket.count
    return passed, failed


def _review_counts(
    activity: Sequence[StepsActivityBucket],
    start: date,
    end: date,
) -> tuple[int, int]:
    passed = failed = 0
    for bucket in activity:
        if not (start <= bucket.study_day <= end):
            continue
        if bucket.rating == 1:
            failed += bucket.count
        else:
            passed += bucket.count
    return passed, failed


def _transition_counts(
    transitions: Sequence[StepsDailyTransitions],
    start: date,
    end: date,
) -> tuple[int, int]:
    learned = relearned = 0
    for row in transitions:
        if start <= row.study_day <= end:
            learned += row.learned
            relearned += row.relearned
    return learned, relearned


def build_activity_sections(
    activity: Sequence[StepsActivityBucket],
    transitions: Sequence[StepsDailyTransitions],
    today: date,
) -> tuple[tuple[StepsTodayCell, ...], tuple[StepsRetentionRow, ...]]:
    """Build the add-on's Today table and true-retention table."""

    today_cells: list[StepsTodayCell] = []
    today_specs: tuple[tuple[StepsTodayKey, int], ...] = (
        ("past-day", 0),
        ("past-week", 6),
        ("past-month", 29),
    )
    key: StepsTodayKey
    for key, days in today_specs:
        start = today - timedelta(days=days)
        young_passed, young_failed, mature_passed, mature_failed = (
            _retention_counts(activity, start, today)
        )
        super_passed, super_failed = _supermature_counts(activity, start, today)
        passed, failed = _review_counts(activity, start, today)
        learned, relearned = _transition_counts(transitions, start, today)
        today_cells.append(
            StepsTodayCell(
                key=key,
                true_retention=_rate(
                    young_passed + mature_passed,
                    young_failed + mature_failed,
                ),
                supermature_rate=_rate(super_passed, super_failed),
                passed_reviews=passed,
                flunked_reviews=failed,
                new_cards_learned=learned,
                cards_relearned=relearned,
            )
        )

    retention_rows: list[StepsRetentionRow] = []
    retention_specs: tuple[tuple[StepsRetentionKey, date], ...] = (
        ("today", today),
        ("yesterday", today - timedelta(days=1)),
        ("last-week", today - timedelta(days=6)),
        ("last-year", today - timedelta(days=364)),
    )
    period: StepsRetentionKey
    for period, start in retention_specs:
        end = today if period != "yesterday" else today - timedelta(days=1)
        young_passed, young_failed, mature_passed, mature_failed = (
            _retention_counts(activity, start, end)
        )
        learned, relearned = _transition_counts(transitions, start, end)
        total_passed = young_passed + mature_passed
        total_failed = young_failed + mature_failed
        retention_rows.append(
            StepsRetentionRow(
                key=period,
                young_passed=young_passed,
                young_failed=young_failed,
                young=_rate(young_passed, young_failed),
                mature_passed=mature_passed,
                mature_failed=mature_failed,
                mature=_rate(mature_passed, mature_failed),
                total_passed=total_passed,
                total_failed=total_failed,
                total=_rate(total_passed, total_failed),
                learned=learned,
                relearned=relearned,
            )
        )
    return tuple(today_cells), tuple(retention_rows)


def build_summary(
    cards: Sequence[StepsSummaryCard],
    review_time_ms: int,
    parameters_by_preset: Mapping[UUID, Sequence[float] | None],
    now: datetime,
    curve: StepsCurve,
    fallback_decay: float,
) -> StepsSummary:
    """The add-on's studied-cards, time, and knowledge-acquisition summary."""

    studied = [card for card in cards if card.state != 0 and not card.suspended]
    knowledge = 0.0
    for card in studied:
        if card.stability is None or card.last_review is None:
            continue
        decay = decay_for_parameters(parameters_by_preset.get(card.preset_id))
        if decay == -DEFAULT_DECAY and fallback_decay < 0:
            decay = fallback_decay
        seconds = max(0, int((now - card.last_review).total_seconds()))
        knowledge += curve.retrievability_at_seconds(
            card.stability,
            seconds,
            decay,
        )
    hours = review_time_ms / 3_600_000
    return StepsSummary(
        studied_cards=len(studied),
        total_review_time_seconds=round(review_time_ms / 1000, 1),
        knowledge_acquisition_rate=(
            round(knowledge / hours, 1) if hours > 0 else None
        ),
    )


__all__ = [
    "BucketStats",
    "DEFAULT_DECAY",
    "LearningRecommendation",
    "RelearningRecommendation",
    "StepsAnalysis",
    "StepsRecommendations",
    "StepsRetentionKey",
    "StepsRetentionRow",
    "StepsSummary",
    "StepsTodayCell",
    "StepsTodayKey",
    "analyse_bucket",
    "analyse_steps",
    "build_activity_sections",
    "build_summary",
    "decay_for_parameters",
    "fit_stability",
    "recommend_steps",
]
