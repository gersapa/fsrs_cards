"""Unit tests for the FSRS-6 optimizer supplied by ``fsrs-full``.

The app no longer keeps an optimizer adapter: fitting, the 400/1,000 review
thresholds, and the "30 days and twice the reviews" due rule all come from
``fsrs_core.adapters.fsrs.optimizer.RustOptimizer``. These tests pin the small
surface the content service depends on.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fsrs_core.adapters.fsrs.optimizer import (
    RECOMMENDED_OPTIMIZATION_REVIEWS,
    RustOptimizer,
)
from fsrs_core.kernel.defaults import DEFAULT_FSRS6_PARAMETERS
from fsrs_core.kernel.errors import InsufficientReviewHistory

START = datetime(2026, 1, 1, tzinfo=UTC)


def _log(card_id: str, day: int, *, rating: int = 3, elapsed: int = 0):
    return SimpleNamespace(
        id=f"{card_id}-{day}",
        card_id=card_id,
        rating=rating,
        review_time=START + timedelta(days=day),
        elapsed_study_days=elapsed,
    )


def test_optimizer_requires_at_least_four_hundred_reviews() -> None:
    logs = [_log(f"card-{index}", index, elapsed=index) for index in range(10)]
    with pytest.raises(InsufficientReviewHistory) as raised:
        RustOptimizer().optimize(logs, DEFAULT_FSRS6_PARAMETERS)
    assert "at least 400" in str(raised.value)


def test_optimizer_fits_twenty_one_weights() -> None:
    logs = []
    for card in range(200):
        for index, (rating, gap) in enumerate(
            [(3, 0), (3, 1), (3, 3), (2, 7), (3, 15), (4, 30)]
        ):
            logs.append(
                _log(f"card-{card}", card * 40 + index, rating=rating, elapsed=gap)
            )
    assert len(logs) >= RECOMMENDED_OPTIMIZATION_REVIEWS
    fit = RustOptimizer().optimize(logs, DEFAULT_FSRS6_PARAMETERS)
    assert len(fit.parameters) == 21
    assert all(value == value and abs(value) < 1e6 for value in fit.parameters)
    assert fit.review_count == len(logs)
    assert fit.card_count == 200
    assert fit.duration_ms >= 0


def test_status_reports_thresholds_and_the_due_policy() -> None:
    optimizer = RustOptimizer()
    below = [_log(f"card-{index}", index, elapsed=index) for index in range(399)]
    at_threshold = [
        _log(f"card-{index}", index, elapsed=index) for index in range(400)
    ]

    insufficient = optimizer.status(below)
    assert insufficient.can_optimize is False
    assert insufficient.is_due is False

    first_run = optimizer.status(at_threshold)
    assert first_run.can_optimize is True
    assert first_run.recommended is False
    assert first_run.is_due is True

    waiting = optimizer.status(
        at_threshold,
        last_optimized_at_review_count=400,
        days_since_last=10,
    )
    assert waiting.is_due is False

    due_again = optimizer.status(
        at_threshold,
        last_optimized_at_review_count=200,
        days_since_last=30,
    )
    assert due_again.is_due is True
