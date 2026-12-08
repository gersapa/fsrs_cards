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
    DisplayOrder,
    QueueCandidate,
    QueueMeta,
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


def _card(
    index: int,
    *,
    state: State,
    due: datetime,
    difficulty: float = 5.0,
    created_at: datetime | None = None,
    last_review: datetime | None = None,
) -> Card:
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
        difficulty=difficulty,
        due=due,
        last_review=last_review or due - timedelta(days=10),
        created_at=created_at or due - timedelta(days=20),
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
    difficulty: float = 5.0,
    created_at: datetime | None = None,
    last_review: datetime | None = None,
    interday: bool = False,
    retrievability: float | None = None,
    meta: QueueMeta | None = None,
) -> QueueCandidate:
    state = State.NEW if category == "new" else State.REVIEW
    return QueueCandidate(
        card=_card(
            index,
            state=state,
            due=due,
            difficulty=difficulty,
            created_at=created_at,
            last_review=last_review,
        ),
        category=category,
        importance_tier=tier,
        importance_value=value,
        weight=weight,
        interday=interday,
        retrievability=retrievability,
        meta=meta,
    )


def _display(**overrides: object) -> DisplayOrder:
    return DisplayOrder(**overrides)  # type: ignore[arg-type]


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


# -- display order (ADR 0026) ----------------------------------------------


def test_display_new_before_reviews() -> None:
    review = _candidate(1, category="review")
    new = _candidate(2, category="new")
    ordered = order_candidates(
        [review, new],
        SessionSettings(display_order=_display(new_review_order="before")),
        seed=1,
    )
    assert [candidate.category for candidate in ordered] == ["new", "review"]


def test_display_new_after_reviews_default() -> None:
    review = _candidate(1, category="review")
    new = _candidate(2, category="new")
    ordered = order_candidates(
        [new, review],
        SessionSettings(display_order=_display(new_review_order="after")),
        seed=1,
    )
    assert [candidate.category for candidate in ordered] == ["review", "new"]


def test_display_mix_interleaves_new_into_reviews() -> None:
    reviews = [_candidate(index, category="review") for index in range(1, 5)]
    new = [_candidate(index, category="new") for index in range(5, 7)]
    ordered = order_candidates(
        [*reviews, *new],
        SessionSettings(display_order=_display(new_review_order="mix")),
        seed=1,
    )
    categories = [candidate.category for candidate in ordered]
    assert categories.count("review") == 4
    assert categories.count("new") == 2
    assert categories != ["review"] * 4 + ["new"] * 2


def test_display_places_interday_learning_separately() -> None:
    review = _candidate(1, category="review")
    same_day = _candidate(2, category="learning")
    interday = _candidate(3, category="learning", interday=True)
    ordered = order_candidates(
        [review, interday, same_day],
        SessionSettings(display_order=_display(interday_order="after")),
        seed=1,
    )
    assert [candidate.card.id.int for candidate in ordered] == [102, 101, 103]


def test_display_new_sort_by_card_type() -> None:
    later_type = _candidate(
        1,
        category="new",
        meta=QueueMeta(template_key="z", card_ordinal=0),
    )
    early_type = _candidate(
        2,
        category="new",
        meta=QueueMeta(template_key="a", card_ordinal=0),
    )
    ordered = order_candidates(
        [later_type, early_type],
        SessionSettings(display_order=_display(new_sort_order="card_type_order")),
        seed=1,
    )
    assert [candidate.card.id.int for candidate in ordered] == [102, 101]


def test_display_new_sort_by_random_note_then_type() -> None:
    first = _candidate(
        1,
        category="new",
        meta=QueueMeta(note_id=UUID(int=11), template_key="a"),
    )
    second = _candidate(
        2,
        category="new",
        meta=QueueMeta(note_id=UUID(int=12), template_key="a"),
    )
    first_run = order_candidates(
        [first, second],
        SessionSettings(
            display_order=_display(new_sort_order="random_note_card_type")
        ),
        seed=9,
    )
    second_run = order_candidates(
        [first, second],
        SessionSettings(
            display_order=_display(new_sort_order="random_note_card_type")
        ),
        seed=9,
    )
    assert [candidate.card.id for candidate in first_run] == [
        candidate.card.id for candidate in second_run
    ]


def test_display_review_sort_by_interval() -> None:
    short = _candidate(
        1,
        category="review",
        due=NOW,
        last_review=NOW - timedelta(days=2),
    )
    long = _candidate(
        2,
        category="review",
        due=NOW,
        last_review=NOW - timedelta(days=30),
    )
    ordered = order_candidates(
        [long, short],
        SessionSettings(
            display_order=_display(review_sort_order="ascending_intervals")
        ),
        seed=1,
    )
    assert [candidate.card.id.int for candidate in ordered] == [101, 102]


def test_display_review_sort_by_difficulty() -> None:
    easy = _candidate(1, category="review", difficulty=2.0)
    hard = _candidate(2, category="review", difficulty=9.0)
    ordered = order_candidates(
        [hard, easy],
        SessionSettings(display_order=_display(review_sort_order="easy_first")),
        seed=1,
    )
    assert [candidate.card.id.int for candidate in ordered] == [101, 102]


def test_display_review_sort_by_retrievability() -> None:
    low = _candidate(1, category="review", retrievability=0.2)
    high = _candidate(2, category="review", retrievability=0.9)
    ordered = order_candidates(
        [high, low],
        SessionSettings(
            display_order=_display(review_sort_order="ascending_retrievability")
        ),
        seed=1,
    )
    assert [candidate.card.id.int for candidate in ordered] == [101, 102]


def test_display_review_sort_by_added_order() -> None:
    earlier = _candidate(
        1,
        category="review",
        created_at=NOW - timedelta(days=5),
    )
    later = _candidate(
        2,
        category="review",
        created_at=NOW - timedelta(days=1),
    )
    ordered = order_candidates(
        [later, earlier],
        SessionSettings(display_order=_display(review_sort_order="latest_added")),
        seed=1,
    )
    assert [candidate.card.id.int for candidate in ordered] == [102, 101]


def test_display_order_is_seed_stable() -> None:
    candidates = [
        _candidate(index, category="review", tier=(index % 3) + 1)
        for index in range(1, 12)
    ]
    settings = SessionSettings(display_order=_display(review_sort_order="random"))
    first = order_candidates(candidates, settings, seed=44)
    second = order_candidates(candidates, settings, seed=44)
    assert [candidate.card.id for candidate in first] == [
        candidate.card.id for candidate in second
    ]
    assert {candidate.card.id for candidate in first} == {
        candidate.card.id for candidate in candidates
    }
