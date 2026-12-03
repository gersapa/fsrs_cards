"""Unit tests for the pure Steps Stats algorithm."""

from __future__ import annotations

import math
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

from fsrs_core.adapters.fsrs.engine import PyFsrsEngine

from fsrs_cards_api.modules.statistics.models import (
    STEPS_AGAIN,
    STEPS_AGAIN_THEN_GOOD,
    STEPS_ELAPSED_MATURE,
    STEPS_ELAPSED_SAME_DAY,
    STEPS_ELAPSED_SUPERMATURE,
    STEPS_ELAPSED_YOUNG,
    STEPS_GOOD,
    STEPS_HARD,
    STEPS_LAPSE,
    STEPS_RENDER_ORDER,
    StepsActivityBucket,
    StepsDailyTransitions,
    StepsSampleRecord,
    StepsSummaryCard,
)
from fsrs_cards_api.modules.statistics.steps import (
    BucketStats,
    StepsAnalysis,
    _step_for,
    analyse_bucket,
    analyse_steps,
    build_activity_sections,
    build_summary,
    decay_for_parameters,
    fit_stability,
    recommend_steps,
)

CURVE = PyFsrsEngine()
DECAY = decay_for_parameters([0.0] * 20 + [0.1542])


def _samples(*values: tuple[float, int], group: int = STEPS_AGAIN):
    return [
        StepsSampleRecord(group=group, delay_seconds=delay, recall=recall)
        for delay, recall in values
    ]


def _row(
    group: int,
    *,
    count: int,
    stability: float = 600.0,
    retention: float = 0.9,
) -> BucketStats:
    return BucketStats(
        group=group,
        count=count,
        available=count >= 4,
        delay_q1_seconds=60 if count >= 4 else None,
        delay_q2_seconds=120 if count >= 4 else None,
        delay_q3_seconds=300 if count >= 4 else None,
        r1=retention if count >= 4 else None,
        r2=retention if count >= 4 else None,
        r3=retention if count >= 4 else None,
        r4=retention if count >= 4 else None,
        retention=retention if count >= 4 else None,
        stability_seconds=round(stability) if count >= 4 else None,
        recommendation_stability_seconds=stability,
    )


def _analysis(rows: dict[int, BucketStats]) -> StepsAnalysis:
    return StepsAnalysis(tuple(rows[group] for group in STEPS_RENDER_ORDER))


def test_quartile_boundaries_average_on_even_splits() -> None:
    stats = analyse_bucket(
        STEPS_AGAIN,
        _samples((10, 1), (20, 1), (30, 0), (40, 1)),
        CURVE,
        DECAY,
    )

    assert stats.count == 4
    assert stats.available is True
    assert stats.delay_q1_seconds == 15
    assert stats.delay_q2_seconds == 25
    assert stats.delay_q3_seconds == 35
    assert stats.r1 == 1.0
    assert stats.r2 == 1.0
    assert stats.r3 == 0.0
    assert stats.r4 == 1.0
    assert stats.retention == 0.75


def test_rows_below_four_samples_are_unavailable() -> None:
    stats = analyse_bucket(
        STEPS_AGAIN,
        _samples((10, 1), (20, 1), (30, 1)),
        CURVE,
        DECAY,
    )

    assert stats.count == 3
    assert stats.available is False
    assert stats.delay_q1_seconds is None
    assert stats.r1 is None
    assert stats.stability_seconds is None
    assert stats.recommendation_stability_seconds == 86400


def test_retention_zero_or_one_suppresses_the_recommendation_only() -> None:
    stats = analyse_bucket(
        STEPS_AGAIN,
        _samples((10, 1), (20, 1), (30, 1), (40, 1)),
        CURVE,
        DECAY,
    )

    assert stats.retention == 1.0
    assert stats.stability_seconds is not None
    assert stats.recommendation_stability_seconds == 86400


def test_fit_stability_lands_between_the_observed_delays() -> None:
    fit = fit_stability(
        [(60.0, 1), (600.0, 1), (6000.0, 0), (60000.0, 0)],
        CURVE,
        DECAY,
    )

    assert 1 < fit < 60000


def test_step_inverse_matches_the_curve() -> None:
    # The curve is defined so R(t = stability) = 0.9.
    step = _step_for(600.0, 0.9, CURVE, DECAY)

    assert step is not None
    assert math.isclose(step, 600.0, rel_tol=0.02)


def test_step_is_empty_beyond_twelve_hours() -> None:
    assert _step_for(86400.0, 0.9, CURVE, DECAY) is None


def test_analysis_returns_all_six_rows_in_render_order() -> None:
    analysis = analyse_steps(
        _samples((10, 1), (20, 1), (30, 1), (40, 0)),
        CURVE,
        DECAY,
    )

    assert [row.group for row in analysis.rows] == list(STEPS_RENDER_ORDER)
    assert analysis.any_available is True


def test_learning_insufficient_below_one_hundred_samples() -> None:
    rows = {group: _row(group, count=0) for group in STEPS_RENDER_ORDER}
    rows[STEPS_AGAIN] = _row(STEPS_AGAIN, count=99)
    recommendation = recommend_steps(_analysis(rows), 0.9, CURVE, DECAY)

    assert recommendation.learning.status == "insufficient"
    assert recommendation.learning.steps_seconds == ()
    assert recommendation.relearning.status == "insufficient"


def test_learning_single_when_second_step_has_too_few_samples() -> None:
    rows = {group: _row(group, count=0) for group in STEPS_RENDER_ORDER}
    rows[STEPS_AGAIN] = _row(STEPS_AGAIN, count=100, stability=600.0)
    rows[STEPS_HARD] = _row(STEPS_HARD, count=10)
    rows[STEPS_GOOD] = _row(STEPS_GOOD, count=10)
    rows[STEPS_AGAIN_THEN_GOOD] = _row(STEPS_AGAIN_THEN_GOOD, count=10)
    recommendation = recommend_steps(_analysis(rows), 0.9, CURVE, DECAY)

    assert recommendation.learning.status == "single"
    assert len(recommendation.learning.steps_seconds) == 1


def test_learning_two_steps_uses_the_candidate_minimum() -> None:
    rows = {group: _row(group, count=100) for group in STEPS_RENDER_ORDER}
    rows[STEPS_AGAIN] = _row(STEPS_AGAIN, count=100, stability=600.0)
    rows[STEPS_HARD] = _row(STEPS_HARD, count=100, stability=900.0)
    rows[STEPS_GOOD] = _row(STEPS_GOOD, count=100, stability=1200.0)
    rows[STEPS_AGAIN_THEN_GOOD] = _row(
        STEPS_AGAIN_THEN_GOOD,
        count=100,
        stability=1800.0,
    )
    recommendation = recommend_steps(_analysis(rows), 0.9, CURVE, DECAY)

    assert recommendation.learning.status == "two"
    assert len(recommendation.learning.steps_seconds) == 2
    # 2*S(Hard) - S(Again) = 1200 is the minimum candidate.
    assert math.isclose(
        recommendation.learning.steps_seconds[1],
        1200.0,
        rel_tol=0.02,
    )


def test_learning_blank_when_no_step_is_useful() -> None:
    rows = {
        group: _row(group, count=100, stability=86400.0)
        for group in STEPS_RENDER_ORDER
    }
    recommendation = recommend_steps(_analysis(rows), 0.9, CURVE, DECAY)

    assert recommendation.learning.status == "blank"


def test_relearning_recommendation_branches() -> None:
    rows = {group: _row(group, count=0) for group in STEPS_RENDER_ORDER}
    rows[STEPS_LAPSE] = _row(STEPS_LAPSE, count=50)
    recommendation = recommend_steps(_analysis(rows), 0.9, CURVE, DECAY)
    assert recommendation.relearning.status == "insufficient"

    rows[STEPS_LAPSE] = _row(STEPS_LAPSE, count=100, stability=86400.0)
    recommendation = recommend_steps(_analysis(rows), 0.9, CURVE, DECAY)
    assert recommendation.relearning.status == "not_needed"

    rows[STEPS_LAPSE] = _row(STEPS_LAPSE, count=100, stability=600.0)
    recommendation = recommend_steps(_analysis(rows), 0.9, CURVE, DECAY)
    assert recommendation.relearning.status == "recommended"
    assert recommendation.relearning.step_seconds is not None


def test_decay_falls_back_when_parameters_are_missing() -> None:
    assert decay_for_parameters(()) == -0.1542


def test_build_activity_sections_matches_the_add_on_tables() -> None:
    today = date(2026, 12, 3)
    activity = [
        # Young review pass, yesterday.
        StepsActivityBucket(today - timedelta(days=1), 3, 2, 2, STEPS_ELAPSED_YOUNG, 2, 0),
        # Mature review fail, today.
        StepsActivityBucket(today, 1, 2, 3, STEPS_ELAPSED_MATURE, 1, 0),
        # Supermature review pass, today.
        StepsActivityBucket(today, 3, 2, 2, STEPS_ELAPSED_SUPERMATURE, 1, 0),
        # A learning answer only counts in the passed/flunked totals.
        StepsActivityBucket(today, 1, 0, 1, STEPS_ELAPSED_SAME_DAY, 1, 0),
    ]
    transitions = [
        StepsDailyTransitions(today, learned=1, relearned=1),
    ]

    cells, rows = build_activity_sections(activity, transitions, today)
    by_key = {cell.key: cell for cell in cells}
    assert by_key["past-day"].passed_reviews == 1
    assert by_key["past-day"].flunked_reviews == 2
    # Today: mature fail + supermature pass = 1/2, supermature = 1/1.
    assert by_key["past-day"].true_retention == 0.5
    assert by_key["past-day"].supermature_rate == 1.0
    assert by_key["past-day"].new_cards_learned == 1
    assert by_key["past-day"].cards_relearned == 1
    # Last week adds yesterday's two young passes: 3/4.
    assert by_key["past-week"].true_retention == 3 / 4

    retention = {row.key: row for row in rows}
    assert retention["today"].young_passed == 0
    assert retention["today"].mature_passed == 1
    assert retention["today"].mature_failed == 1
    assert retention["today"].total == 0.5
    assert retention["last-week"].young_passed == 2
    assert retention["last-week"].learned == 1
    assert retention["yesterday"].young == 1.0


def test_build_summary_counts_studied_cards_and_knowledge() -> None:
    now = datetime(2026, 12, 3, 12, tzinfo=UTC)
    preset_id = uuid4()
    other_preset = uuid4()
    studied = StepsSummaryCard(
        card_id=uuid4(),
        preset_id=preset_id,
        state=2,
        stability=10.0,
        last_review=now - timedelta(days=1),
        suspended=False,
    )
    suspended = StepsSummaryCard(
        card_id=uuid4(),
        preset_id=preset_id,
        state=2,
        stability=10.0,
        last_review=now,
        suspended=True,
    )
    new_card = StepsSummaryCard(
        card_id=uuid4(),
        preset_id=other_preset,
        state=0,
        stability=None,
        last_review=None,
        suspended=False,
    )
    retrieval = CURVE.retrievability_at_seconds(10.0, 86400, DECAY)

    summary = build_summary(
        [studied, suspended, new_card],
        review_time_ms=3_600_000,
        parameters_by_preset={preset_id: [0.0] * 20 + [0.1542]},
        now=now,
        curve=CURVE,
        fallback_decay=DECAY,
    )
    assert summary.studied_cards == 1
    assert summary.total_review_time_seconds == 3600.0
    assert summary.knowledge_acquisition_rate == round(retrieval, 1)
