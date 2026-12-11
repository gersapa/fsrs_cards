"""Unit tests for the forgetting-curve projection."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import cast
from uuid import uuid4

import pytest
from fsrs_core.domain.card import Card
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.enums import Rating, State

from fsrs_cards_api.modules.reviews.forgetting_curve import build_forgetting_curve
from fsrs_cards_api.modules.reviews.models import CurveMode, CurveRange

_NOW = datetime(2026, 12, 10, 12, tzinfo=UTC)
_PRESET = uuid4()
_DECAY = -0.1542


class _Engine:
    """A simple linear decay, so interval values are easy to assert."""

    def retrievability_at(
        self,
        stability: float,
        elapsed_days: int,
        decay: float,
    ) -> float:
        return max(0.0, 1.0 - elapsed_days / (stability * 10.0))

    def retrievability_at_seconds(
        self,
        stability: float,
        seconds_elapsed: int,
        decay: float,
    ) -> float:
        return max(
            0.0,
            1.0 - (seconds_elapsed / 86_400.0) / (stability * 10.0),
        )


def _log(
    *,
    at: datetime,
    sequence: int,
    state_before: State = State.REVIEW,
    stability_before: float | None = 5.0,
    stability_after: float = 5.0,
    difficulty_after: float = 5.0,
    elapsed_engine_days: int = 0,
    scheduled_interval_seconds: int = 86_400,
    rating: Rating = Rating.GOOD,
) -> ReviewLog:
    return cast(
        ReviewLog,
        SimpleNamespace(
            sequence=sequence,
            rating=rating,
            review_time=at,
            state_before=state_before,
            stability_before=stability_before,
            stability_after=stability_after,
            difficulty_after=difficulty_after,
            elapsed_engine_days=elapsed_engine_days,
            scheduled_interval_seconds=scheduled_interval_seconds,
            preset_id=_PRESET,
            preset_version=1,
            utc_offset_minutes=0,
        ),
    )


def _card(
    *,
    due: datetime,
    last_review: datetime | None,
    stability: float | None = 10.0,
    state: State = State.REVIEW,
) -> Card:
    return cast(
        Card,
        SimpleNamespace(
            state=state,
            due=due,
            stability=stability,
            last_review=last_review,
            preset_id=_PRESET,
        ),
    )


def _build(
    logs: list[ReviewLog],
    *,
    card: Card | None = None,
    range_: CurveRange = "all",
    mode: CurveMode = "first",
):
    due = _NOW + timedelta(days=5)
    return build_forgetting_curve(
        card=card
        or _card(due=due, last_review=logs[-1].review_time if logs else None),
        logs=logs,
        range_=range_,
        mode=mode,
        now=_NOW,
        engine=_Engine(),
        decay_for=lambda _log: _DECAY,
        tail_decay=_DECAY,
    )


def test_two_reviews_produce_spikes_and_decay() -> None:
    first = _NOW - timedelta(days=10)
    second = _NOW - timedelta(days=5)
    logs = [
        _log(at=first, sequence=0, stability_before=None, stability_after=5.0),
        _log(
            at=second,
            sequence=1,
            stability_before=5.0,
            stability_after=10.0,
            difficulty_after=6.0,
            elapsed_engine_days=5,
            scheduled_interval_seconds=5 * 86_400,
        ),
    ]

    curve = _build(logs)

    assert curve.domain_start == first
    assert curve.domain_end == _NOW + timedelta(days=10)
    assert curve.forecast_end == _NOW + timedelta(days=10)
    assert curve.due == _NOW + timedelta(days=5)
    assert not curve.truncated

    first_point = curve.points[0]
    assert first_point.at == first
    assert first_point.retrievability == 1.0
    assert first_point.segment == 0
    assert first_point.stability == 5.0

    pre = [point for point in curve.points if point.at == second and point.segment == 0]
    post = [point for point in curve.points if point.at == second and point.segment == 1]
    assert len(pre) == 1
    assert pre[0].retrievability == pytest.approx(0.9)
    assert len(post) == 1
    assert post[0].retrievability == 1.0
    assert post[0].stability == 10.0
    assert post[0].difficulty == 6.0

    assert curve.reviews[1].retrievability_before == pytest.approx(0.9)
    assert curve.reviews[1].stability_after == 10.0
    assert curve.reviews[1].difficulty_after == 6.0
    assert any(point.phase == "future" for point in curve.points)
    assert all(0.0 <= point.retrievability <= 1.0 for point in curve.points)


def test_first_and_last_windows_differ_and_all_is_shared() -> None:
    first = _NOW - timedelta(days=100)
    second = first + timedelta(days=10)
    logs = [
        _log(at=first, sequence=0, stability_before=None),
        _log(at=second, sequence=1, elapsed_engine_days=10),
    ]

    first_week = _build(logs, range_="week", mode="first")
    assert first_week.domain_start == first
    assert first_week.domain_end == first + timedelta(days=7)
    assert all(point.at <= first + timedelta(days=7) for point in first_week.points)
    assert [review.sequence for review in first_week.reviews] == [0]

    last_week = _build(logs, range_="week", mode="last")
    assert last_week.domain_start == _NOW - timedelta(days=7)
    assert last_week.domain_end == last_week.forecast_end

    all_first = _build(logs, range_="all", mode="first")
    all_last = _build(logs, range_="all", mode="last")
    assert all_first.domain_start == all_last.domain_start == first
    assert all_first.domain_end == all_last.domain_end
    assert all_first.mode == "first"
    assert all_last.mode == "last"


def test_a_window_clipped_mid_interval_samples_the_decayed_value() -> None:
    first = _NOW - timedelta(days=20)
    second = first + timedelta(days=10)
    logs = [
        _log(at=first, sequence=0, stability_before=None, stability_after=5.0),
        _log(
            at=second,
            sequence=1,
            stability_before=5.0,
            stability_after=5.0,
            elapsed_engine_days=10,
        ),
    ]

    curve = _build(logs, range_="week", mode="first")

    assert curve.domain_end == first + timedelta(days=7)
    edge = [point for point in curve.points if point.at == curve.domain_end]
    assert len(edge) == 1
    assert edge[0].segment == 0
    # 7 days of decay, not the 10-day pre-grading value of the next review.
    assert edge[0].retrievability == pytest.approx(0.86)


def test_reset_starts_a_segment_without_a_pre_grade_value() -> None:
    first = _NOW - timedelta(days=30)
    second = _NOW - timedelta(days=20)
    reset = _NOW - timedelta(days=10)
    logs = [
        _log(at=first, sequence=0, stability_before=None),
        _log(at=second, sequence=1, elapsed_engine_days=10),
        _log(
            at=reset,
            sequence=2,
            state_before=State.NEW,
            stability_before=None,
            stability_after=2.0,
            elapsed_engine_days=10,
        ),
    ]

    curve = _build(logs)

    assert curve.reviews[2].retrievability_before is None
    old_end = [
        point for point in curve.points if point.at == reset and point.segment == 1
    ]
    new_start = [
        point for point in curve.points if point.at == reset and point.segment == 2
    ]
    assert old_end
    assert new_start and new_start[0].retrievability == 1.0


def test_a_new_card_has_no_forecast_tail() -> None:
    first = _NOW - timedelta(days=10)
    logs = [_log(at=first, sequence=0, stability_before=None)]
    card = _card(due=_NOW, last_review=None, stability=None, state=State.NEW)

    curve = _build(logs, card=card)

    assert curve.forecast_end is None
    assert curve.due is None
    assert curve.domain_end == first
    assert all(point.phase == "past" for point in curve.points)


def test_point_and_review_budgets_are_bounded() -> None:
    start = _NOW - timedelta(days=400)
    logs = [
        _log(
            at=start + timedelta(days=index),
            sequence=index,
            stability_before=None if index == 0 else 5.0,
            elapsed_engine_days=1,
        )
        for index in range(400)
    ]

    curve = _build(logs)

    assert len(curve.points) <= 1200
    assert 0 < len(curve.reviews) <= 300
    assert curve.truncated
    assert curve.points[0].at == start
    assert curve.points[-1].at == curve.domain_end


def test_empty_and_invalid_stability_are_safe() -> None:
    empty = _build([])
    assert empty.points == ()
    assert empty.reviews == ()
    assert empty.domain_start is None

    invalid = _build(
        [
            _log(
                at=_NOW - timedelta(days=1),
                sequence=0,
                stability_before=None,
                stability_after=0.0,
            )
        ]
    )
    assert invalid.points == ()
    assert len(invalid.reviews) == 1
