"""Weighted allocation and inheritance tests (ADR 0015)."""

from __future__ import annotations

from uuid import UUID

import pytest

from fsrs_cards_api.modules.sessions.errors import InvalidScope
from fsrs_cards_api.modules.sessions.weighted import (
    DeckInfo,
    WeightedBucket,
    allocate_weighted,
    resolve_deck_weights,
)

P1 = UUID(int=1001)
P2 = UUID(int=1002)


def _deck(value: int, parent: int | None = None) -> tuple[UUID, DeckInfo]:
    deck_id = UUID(int=value)
    return deck_id, DeckInfo(deck_id, UUID(int=parent) if parent else None)


def test_weight_inheritance_from_nearest_explicit_ancestor() -> None:
    a, info_a = _deck(1)
    b, info_b = _deck(2, parent=1)
    c, info_c = _deck(3, parent=2)
    decks = {a: info_a, b: info_b, c: info_c}
    explicit = {a: 500}

    assert resolve_deck_weights([a], decks, explicit) == {a: 500}
    assert resolve_deck_weights([b], decks, explicit) == {b: 500}
    assert resolve_deck_weights([c], decks, explicit) == {c: 500}
    assert resolve_deck_weights([b], decks, {a: 500, b: 200}) == {b: 200}


def test_weight_resolution_errors() -> None:
    a, info_a = _deck(1)
    b, info_b = _deck(2, parent=1)
    decks = {a: info_a, b: info_b}
    with pytest.raises(InvalidScope):
        resolve_deck_weights([a], decks, {})
    with pytest.raises(InvalidScope):
        resolve_deck_weights([a, b], decks, {a: 0, b: 0})
    with pytest.raises(InvalidScope):
        resolve_deck_weights([], decks, {a: 100})


def test_explicit_zero_excludes_a_deck() -> None:
    a, info_a = _deck(1)
    b, info_b = _deck(2)
    resolved = resolve_deck_weights([a, b], {a: info_a, b: info_b}, {a: 0, b: 100})
    assert resolved == {a: 0, b: 100}


def test_largest_remainder_and_deterministic_tie_break() -> None:
    a, info_a = _deck(1)
    b, info_b = _deck(2)
    buckets = [
        WeightedBucket(a, 1, {P1: 20}),
        WeightedBucket(b, 2, {P1: 20}),
    ]
    allocation = allocate_weighted(10, buckets, {P1: 200})
    assert {item.deck_id: item.allocated for item in allocation.buckets} == {
        a: 3,
        b: 7,
    }

    equal = [
        WeightedBucket(a, 1, {P1: 20}),
        WeightedBucket(b, 1, {P1: 20}),
    ]
    tied = allocate_weighted(5, equal, {P1: 200})
    assert {item.deck_id: item.allocated for item in tied.buckets} == {a: 3, b: 2}


def test_due_count_caps_redistribute_surplus() -> None:
    a, _ = _deck(1)
    b, _ = _deck(2)
    buckets = [
        WeightedBucket(a, 9, {P1: 2}),
        WeightedBucket(b, 1, {P1: 10}),
    ]
    allocation = allocate_weighted(10, buckets, {P1: 200})
    by_deck = {item.deck_id: item.allocated for item in allocation.buckets}
    assert by_deck == {a: 2, b: 8}
    assert allocation.allocated == 10
    assert allocation.unallocated == 0


def test_shared_preset_allowance_caps_total() -> None:
    a, _ = _deck(1)
    b, _ = _deck(2)
    buckets = [
        WeightedBucket(a, 1, {P1: 10}),
        WeightedBucket(b, 1, {P1: 10}),
    ]
    allocation = allocate_weighted(10, buckets, {P1: 3})
    assert allocation.allocated == 3
    assert allocation.unallocated == 7
    assert allocation.effective_target == 3
    assert sum(item.allocated for item in allocation.buckets) == 3


def test_multiple_presets_per_bucket_respect_each_allowance() -> None:
    a, _ = _deck(1)
    b, _ = _deck(2)
    buckets = [
        WeightedBucket(a, 1, {P1: 5, P2: 5}),
        WeightedBucket(b, 1, {P2: 5}),
    ]
    allocation = allocate_weighted(6, buckets, {P1: 2, P2: 2})
    assert allocation.effective_target == 4
    assert allocation.allocated == 4
    by_deck = {item.deck_id: dict(item.by_preset) for item in allocation.buckets}
    assert sum(by_deck[a].values()) <= 4
    assert allocation.preset_remaining[P1] >= 0
    assert allocation.preset_remaining[P2] >= 0


def test_target_larger_than_eligible_is_reduced() -> None:
    a, _ = _deck(1)
    b, _ = _deck(2)
    buckets = [
        WeightedBucket(a, 1, {P1: 3}),
        WeightedBucket(b, 1, {P1: 4}),
    ]
    allocation = allocate_weighted(10, buckets, {P1: 200})
    assert allocation.effective_target == 7
    assert allocation.allocated == 7
    assert allocation.unallocated == 3
    assert {item.deck_id: item.allocated for item in allocation.buckets} == {
        a: 3,
        b: 4,
    }


def test_zero_target_and_zero_weight_handling() -> None:
    a, _ = _deck(1)
    b, _ = _deck(2)
    buckets = [WeightedBucket(a, 1, {P1: 5}), WeightedBucket(b, 0, {P1: 5})]
    allocation = allocate_weighted(0, buckets, {P1: 10})
    assert allocation.allocated == 0
    assert allocation.buckets[0].allocated == 0
    # A zero-weight bucket is excluded from the allocation report entirely.
    assert len(allocation.buckets) == 1


def test_allocation_is_deterministic() -> None:
    a, _ = _deck(1)
    b, _ = _deck(2)
    c, _ = _deck(3)
    buckets = [
        WeightedBucket(a, 3, {P1: 10}),
        WeightedBucket(b, 2, {P1: 10}),
        WeightedBucket(c, 1, {P1: 10}),
    ]
    first = allocate_weighted(11, buckets, {P1: 100})
    second = allocate_weighted(11, buckets, {P1: 100})
    assert first == second
