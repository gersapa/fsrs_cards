"""Pure aggregation behind Fast Add's semantic suggestions."""

from __future__ import annotations

from uuid import UUID

from fsrs_cards_api.modules.retrieval.suggestions import (
    Neighbor,
    aggregate_suggestions,
)

DECK_A = UUID("00000000-0000-4000-8000-0000000000a1")
DECK_B = UUID("00000000-0000-4000-8000-0000000000b2")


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
    assert "history" in names

    decks = result.decks
    assert decks[0].deck_id == DECK_A
    assert decks[0].support == 3


def test_relative_floor_drops_distant_hits() -> None:
    result = aggregate_suggestions(
        [
            _neighbor(0.90, ("strong",)),
            _neighbor(0.60, ("weak",)),
        ]
    )
    assert [tag.name for tag in result.tags] == ["strong"]


def test_single_strong_neighbour_can_suggest_a_tag_but_not_a_deck() -> None:
    result = aggregate_suggestions([_neighbor(0.90, ("biology",))])
    assert [tag.name for tag in result.tags] == ["biology"]
    assert result.decks == ()


def test_split_decks_do_not_produce_a_dominant_deck() -> None:
    result = aggregate_suggestions(
        [
            _neighbor(0.90, ("biology",), DECK_A),
            _neighbor(0.88, ("biology",), DECK_B),
        ]
    )
    assert result.decks == ()


def test_deck_share_must_reach_half_the_weight() -> None:
    result = aggregate_suggestions(
        [
            _neighbor(0.95, ("biology",), DECK_A),
            _neighbor(0.94, ("biology",), DECK_A),
            _neighbor(0.80, ("biology",), DECK_B),
        ]
    )
    assert result.decks[0].deck_id == DECK_A
    assert result.decks[0].score >= 0.5
    assert result.decks[0].support == 2

def test_at_most_seven_tags_are_returned() -> None:
    tags = tuple(f"tag{index}" for index in range(10))
    result = aggregate_suggestions(
        [_neighbor(0.90, tags), _neighbor(0.88, tags)]
    )
    assert len(result.tags) == 7

