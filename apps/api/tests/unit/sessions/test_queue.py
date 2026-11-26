"""Ordering and seeded randomization tests (ADR 0012/0017)."""

from __future__ import annotations

import random
from datetime import UTC, date, datetime, timedelta
from typing import Literal
from uuid import UUID

import pytest
from fsrs_core.domain.card import Card
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, PresetId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.sessions.models import (
    QueueCandidate,
    SessionSettings,
)
from fsrs_cards_api.modules.sessions.queue import (
    _effective_importance,
    _exploration_split,
    order_candidates,
    stream_seed,
)

NOW = datetime(2026, 10, 30, 9, 0, tzinfo=UTC)
USER = UserId(UUID(int=1))
PRESET = PresetId(UUID(int=2))


def _card(index: int, *, state: State, due: datetime) -> Card:
    card_id = CardId(UUID(int=100 + index))
    if state is State.NEW:
        return Card.new(USER, PRESET, due, card_id=card_id)
    return Card(
        id=card_id,
        user_id=USER,
        preset_id=PRESET,
        state=State.REVIEW,
        step=None,
        stability=10.0,
        difficulty=5.0,
        due=due,
        last_review=due - timedelta(days=10),
        created_at=due - timedelta(days=20),
        updated_at=due - timedelta(days=10),
        reps=5,
    )


def _candidate(
    index: int,
    *,
    category: Literal["learning", "review", "new"],
    tier: int = 2,
    value: int | None = None,
    weight: float | None = None,
    due: datetime = NOW,
) -> QueueCandidate:
    state = State.NEW if category == "new" else State.REVIEW
    return QueueCandidate(
        card=_card(index, state=state, due=due),
        category=category,
        importance_tier=tier,
        importance_value=value,
        weight=weight,
    )


def test_off_uses_strict_importance_order() -> None:
    candidates = [
        _candidate(1, category="review", tier=3),
        _candidate(2, category="review", tier=1),
        _candidate(3, category="review", tier=2),
    ]
    ordered = order_candidates(
        candidates,
        SessionSettings(randomization_mode="off"),
        seed=7,
    )
    assert [candidate.importance_tier for candidate in ordered] == [1, 2, 3]


def test_due_first_orders_by_due_then_importance() -> None:
    candidates = [
        _candidate(1, category="review", tier=1, due=NOW + timedelta(hours=1)),
        _candidate(2, category="review", tier=3, due=NOW),
        _candidate(3, category="review", tier=2, due=NOW),
    ]
    ordered = order_candidates(
        candidates,
        SessionSettings(
            within_category_order="due_first",
            randomization_mode="off",
        ),
        seed=7,
    )
    assert [candidate.card.id.int for candidate in ordered][:2] == [103, 102]
    assert ordered[2].card.id.int == 101


def test_within_band_shuffle_preserves_bands_and_set() -> None:
    candidates = [
        _candidate(index, category="new", tier=tier)
        for index, tier in enumerate([3, 1, 3, 1, 2, 2, 1, 3], start=1)
    ]
    settings = SessionSettings(
        randomization_mode="within_band",
        exploration_percent=0,
    )
    first = order_candidates(candidates, settings, seed=11)
    second = order_candidates(candidates, settings, seed=11)

    assert [candidate.card.id for candidate in first] == [
        candidate.card.id for candidate in second
    ]
    assert {candidate.card.id for candidate in first} == {
        candidate.card.id for candidate in candidates
    }
    values = [_effective_importance(candidate) for candidate in first]
    assert values == sorted(values, reverse=True)


def test_exploration_quota_and_seed_replay() -> None:
    candidates = [
        _candidate(index, category="review", tier=2)
        for index in range(1, 11)
    ]
    rng_a = random.Random(21)
    rng_b = random.Random(21)
    first = _exploration_split(candidates, percent=30, rng=rng_a)
    second = _exploration_split(candidates, percent=30, rng=rng_b)
    assert [candidate.card.id for candidate in first] == [
        candidate.card.id for candidate in second
    ]
    assert len(first) == 10
    quota = round(10 * 30 / 100)
    assert len(first[:quota]) == quota
    assert {candidate.card.id for candidate in first} == {
        candidate.card.id for candidate in candidates
    }


def test_learning_is_always_first() -> None:
    learning = _candidate(1, category="learning", tier=3, due=NOW + timedelta(hours=2))
    reviews = [
        _candidate(2, category="review", tier=1, due=NOW),
        _candidate(3, category="new", tier=1, due=NOW),
    ]
    ordered = order_candidates(
        [reviews[0], learning, reviews[1]],
        SessionSettings(randomization_mode="off"),
        seed=3,
    )
    assert ordered[0].category == "learning"


def test_category_order_b_merges_review_and_new() -> None:
    candidates = [
        _candidate(1, category="review", tier=3, due=NOW + timedelta(hours=2)),
        _candidate(2, category="new", tier=1, due=NOW),
        _candidate(3, category="review", tier=2, due=NOW + timedelta(hours=1)),
    ]
    ordered = order_candidates(
        candidates,
        SessionSettings(
            category_order="learning_merged",
            randomization_mode="off",
        ),
        seed=3,
    )
    assert [candidate.importance_tier for candidate in ordered] == [1, 2, 3]


def test_weight_precedes_resolved_value() -> None:
    candidates = [
        _candidate(1, category="review", tier=1, value=90, weight=1.0),
        _candidate(2, category="review", tier=3, value=20, weight=50.0),
    ]
    ordered = order_candidates(
        candidates,
        SessionSettings(randomization_mode="off"),
        seed=1,
    )
    assert [candidate.card.id.int for candidate in ordered] == [102, 101]


def test_value_and_tier_fallback_drive_ordering() -> None:
    candidates = [
        _candidate(1, category="review", tier=1, value=30),
        _candidate(2, category="review", tier=3, value=40),
        _candidate(3, category="review", tier=1),
    ]
    ordered = order_candidates(
        candidates,
        SessionSettings(randomization_mode="off"),
        seed=1,
    )
    # Explicit values win; a tier-only candidate falls back to a=90 tenths.
    assert [candidate.card.id.int for candidate in ordered] == [103, 102, 101]


@pytest.mark.parametrize(
    "settings",
    [
        SessionSettings(randomization_mode="off"),
        SessionSettings(randomization_mode="within_band", exploration_percent=0),
        SessionSettings(randomization_mode="exploration", exploration_percent=50),
    ],
)
def test_randomization_never_changes_the_selected_set(
    settings: SessionSettings,
) -> None:
    candidates = [
        _candidate(index, category="review", tier=(index % 3) + 1)
        for index in range(1, 26)
    ]
    ordered = order_candidates(candidates, settings, seed=1234)
    assert {candidate.card.id for candidate in ordered} == {
        candidate.card.id for candidate in candidates
    }
    assert len(ordered) == len(candidates)


def test_stream_seed_is_stable_per_user_and_day() -> None:
    day = StudyDay(date(2026, 10, 30))
    assert stream_seed(USER, day) == stream_seed(USER, day)


def test_stream_seed_varies_by_user_and_day_and_fits_62_bits() -> None:
    day = StudyDay(date(2026, 10, 30))
    seeds = {
        stream_seed(USER, day),
        stream_seed(UserId(UUID(int=99)), day),
        stream_seed(USER, day.add_days(1)),
    }
    assert len(seeds) == 3
    assert all(0 <= seed < (1 << 62) for seed in seeds)
