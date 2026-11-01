"""Unit tests for the FSRS-6 optimizer adapter."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fsrs_core.kernel.defaults import DEFAULT_FSRS6_PARAMETERS

from fsrs_cards_api.infrastructure.fsrs_adapter.optimizer import (
    RECOMMENDED_OPTIMIZATION_REVIEWS,
    InsufficientReviewHistory,
    build_fsrs_items,
    optimize_parameters,
)

START = datetime(2026, 1, 1, tzinfo=UTC)


def _log(card_id: str, day: int, *, rating: int = 3, elapsed: int = 0):
    return SimpleNamespace(
        id=f"{card_id}-{day}",
        card_id=card_id,
        rating=rating,
        review_time=START + timedelta(days=day),
        elapsed_study_days=elapsed,
    )


def test_build_fsrs_items_emits_only_after_a_positive_gap() -> None:
    logs = [
        _log("a", 0, elapsed=0),
        _log("a", 0, rating=4, elapsed=0),
        _log("a", 1, elapsed=1),
        _log("a", 4, elapsed=3),
    ]
    items = build_fsrs_items(logs)
    assert len(items) == 2
    assert items[0].long_term_review_cnt() == 1
    assert items[1].long_term_review_cnt() == 2


def test_optimize_parameters_requires_enough_reviews() -> None:
    logs = [_log("a", index, elapsed=index) for index in range(10)]
    with pytest.raises(InsufficientReviewHistory):
        optimize_parameters(logs, DEFAULT_FSRS6_PARAMETERS)


def test_optimize_parameters_fits_twenty_one_weights() -> None:
    logs = []
    for card in range(200):
        for index, (rating, gap) in enumerate(
            [(3, 0), (3, 1), (3, 3), (2, 7), (3, 15), (4, 30)]
        ):
            logs.append(
                _log(f"card-{card}", card * 40 + index, rating=rating, elapsed=gap)
            )
    assert len(logs) >= RECOMMENDED_OPTIMIZATION_REVIEWS
    parameters, review_count, card_count = optimize_parameters(
        logs,
        DEFAULT_FSRS6_PARAMETERS,
    )
    assert len(parameters) == 21
    assert all(value == value and abs(value) < 1e6 for value in parameters)
    assert review_count == len(logs)
    assert card_count == 200
