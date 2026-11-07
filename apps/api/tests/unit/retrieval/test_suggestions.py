"""Pure aggregation behind Fast Add's semantic suggestions."""

from __future__ import annotations

from uuid import UUID

from fsrs_cards_api.modules.retrieval.suggestions import (
    Neighbor,
    aggregate_suggestions,
)

DECK_A = UUID("00000000-0000-4000-8000-0000000000a1")
DECK_B = UUID("00000000-0000-4000-8000-0000000000b2")
DECK_C = UUID("00000000-0000-4000-8000-0000000000c3")
DECK_D = UUID("00000000-0000-4000-8000-0000000000d4")
DECK_E = UUID("00000000-0000-4000-8000-0000000000e5")


def _neighbor(score: float, tags: tuple[str, ...], deck: UUID = DECK_A) -> Neighbor:
    return Neighbor(score=score, tags=tags, deck_id=deck)


def test_empty_neighbourhood_returns_no_suggestions() -> None:
    result = aggregate_suggestions([])
    assert result.tags == ()
    assert result.decks == ()


def test_weak_neighbours_below_the_absolute_floor_are_ignored() -> None:
    result = aggregate_suggestions([_neighbor(0.10, ("biology",))])
    assert result.tags == ()
    assert result.decks == ()


def test_tags_are_weighted_and_need_support_in_a_larger_set() -> None:
    result = aggregate_suggestions(
        [
            _neighbor(0.90, ("biology", "cells")),
            _neighbor(0.80, ("biology",)),
            _neighbor(0.70, ("history",)),
            _neighbor(0.65, ("chemistry",)),
        ]
    )
    names = [tag.name for tag in result.tags]
    assert names[0] == "biology"
    biology = result.tags[0]
    assert biology.support == 2
    assert 0.4 < biology.score < 1.0
    assert "history" not in names
    assert "chemistry" not in names

    decks = result.decks
    assert decks[0].deck_id == DECK_A
    assert decks[0].support == 4


def test_absolute_floor_drops_distant_hits() -> None:
    result = aggregate_suggestions(
        [
            _neighbor(0.90, ("strong",)),
            _neighbor(0.20, ("weak",)),
        ]
    )
    assert [tag.name for tag in result.tags] == ["strong"]


def test_single_strong_neighbour_can_suggest_a_tag_but_not_a_deck() -> None:
    result = aggregate_suggestions([_neighbor(0.90, ("biology",))])
    assert [tag.name for tag in result.tags] == ["biology"]
    assert result.decks == ()


def test_two_decks_with_two_supporters_each_are_both_returned() -> None:
    result = aggregate_suggestions(
        [
            _neighbor(0.90, (), DECK_A),
            _neighbor(0.90, (), DECK_A),
            _neighbor(0.90, (), DECK_B),
            _neighbor(0.90, (), DECK_B),
        ],
        max_decks=4,
    )
    assert {deck.deck_id for deck in result.decks} == {DECK_A, DECK_B}
    assert all(deck.support == 2 for deck in result.decks)


def test_deck_cap_and_hard_cap() -> None:
    neighbors = [
        _neighbor(0.90, (), deck)
        for deck in (DECK_A, DECK_B, DECK_C, DECK_D, DECK_E)
        for _ in range(2)
    ]
    assert len(aggregate_suggestions(neighbors).decks) == 4
    assert len(aggregate_suggestions(neighbors, max_decks=2).decks) == 2
    assert len(aggregate_suggestions(neighbors, max_decks=8).decks) == 5
    assert len(aggregate_suggestions(neighbors, max_decks=20).decks) == 5


def test_tag_and_deck_minimums_are_independent() -> None:
    untagged = [
        _neighbor(0.90, (), DECK_A),
        _neighbor(0.80, (), DECK_A),
    ]
    decks_only = aggregate_suggestions(
        untagged,
        tag_min_similarity=0.95,
        deck_min_similarity=0.50,
    )
    assert decks_only.tags == ()
    assert [deck.deck_id for deck in decks_only.decks] == [DECK_A]

    tagged = [_neighbor(0.90, ("biology",), DECK_A)]
    tags_only = aggregate_suggestions(
        tagged,
        tag_min_similarity=0.30,
        deck_min_similarity=0.95,
    )
    assert [tag.name for tag in tags_only.tags] == ["biology"]
    assert tags_only.decks == ()


def test_tag_cap_and_hard_cap() -> None:
    tags = tuple(f"tag{index}" for index in range(12))
    neighbors = [_neighbor(0.90, tags), _neighbor(0.88, tags)]
    assert len(aggregate_suggestions(neighbors).tags) == 7
    assert len(aggregate_suggestions(neighbors, max_tags=4).tags) == 4
    assert len(aggregate_suggestions(neighbors, max_tags=12).tags) == 10
