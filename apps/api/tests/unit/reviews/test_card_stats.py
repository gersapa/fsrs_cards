"""Unit tests for the Review stats aggregation."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import cast

from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.enums import Rating, State

from fsrs_cards_api.modules.content.ports import ScheduleChangeRecord
from fsrs_cards_api.modules.reviews.service import _card_stats


def _log(
    *,
    state_before: State,
    rating: Rating,
    duration_ms: int | None,
    scheduled_interval_seconds: int = 86_400,
) -> ReviewLog:
    return cast(
        ReviewLog,
        SimpleNamespace(
            state_before=state_before,
            rating=rating,
            duration_ms=duration_ms,
            scheduled_interval_seconds=scheduled_interval_seconds,
        ),
    )


def _change(kind: str) -> ScheduleChangeRecord:
    return ScheduleChangeRecord(
        kind=kind,
        created_at=datetime(2026, 12, 9, tzinfo=UTC),
        days=1,
    )


def test_card_stats_distinguish_zero_from_missing_duration() -> None:
    logs = [
        _log(state_before=State.LEARNING, rating=Rating.GOOD, duration_ms=1000),
        _log(state_before=State.REVIEW, rating=Rating.GOOD, duration_ms=0),
        _log(state_before=State.REVIEW, rating=Rating.AGAIN, duration_ms=2000),
    ]

    stats = _card_stats(logs, [_change("postponed"), _change("postponed")], State.REVIEW)

    assert stats.review_state_count == 2
    assert stats.correct_review_count == 1
    assert stats.postponement_count == 2
    assert stats.measured_count == 3
    assert stats.fastest_duration_ms == 0
    assert stats.slowest_duration_ms == 2000
    assert stats.average_duration_ms == 1000
    assert stats.total_duration_ms == 3000
    assert stats.scheduled_interval_seconds == 86_400


def test_card_stats_leave_the_interval_empty_for_a_new_card() -> None:
    stats = _card_stats(
        [_log(state_before=State.LEARNING, rating=Rating.GOOD, duration_ms=None)],
        [],
        State.NEW,
    )

    assert stats.review_state_count == 0
    assert stats.measured_count == 0
    assert stats.fastest_duration_ms is None
    assert stats.slowest_duration_ms is None
    assert stats.average_duration_ms is None
    assert stats.total_duration_ms == 0
    assert stats.scheduled_interval_seconds is None


def test_card_stats_are_empty_without_logs() -> None:
    stats = _card_stats([], [], None)

    assert stats.review_state_count == 0
    assert stats.correct_review_count == 0
    assert stats.postponement_count == 0
    assert stats.measured_count == 0
    assert stats.total_duration_ms == 0
    assert stats.scheduled_interval_seconds is None
