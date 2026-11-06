"""Score-weighted tag and deck suggestions from similar notes.

The aggregation is intentionally small and pure: the retrieval service ranks
neighbours, this module turns their tags and decks into a short, deterministic
suggestion list. Nothing here writes and nothing leaves the machine.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

from fsrs_cards_api.modules.content.hashing import canonical_tag

# A draft shorter than this is not worth embedding.
MIN_DRAFT_CHARS = 8
# Similarity floors keep weak, unrelated neighbours out of the vote.
ABSOLUTE_FLOOR = 0.20
RELATIVE_FLOOR = 0.75
# A tag needs at least two neighbours, unless the neighbourhood is tiny.
MIN_TAG_SUPPORT = 2
SMALL_NEIGHBOURHOOD = 3
# A deck suggestion must be dominant, never a minority guess.
MIN_DECK_SUPPORT = 2
MIN_DECK_SHARE = 0.5
# The suggestion request considers a wide neighbourhood so tag support is not lost
# just below a smaller window; the response still returns only the strongest tags.
MAX_SUGGEST_NEIGHBOURS = 100
MAX_TAGS = 7
MAX_DECKS = 3


@dataclass(frozen=True, slots=True)
class Neighbor:
    """One ranked note: its similarity plus the metadata used for voting."""

    score: float
    tags: tuple[str, ...]
    deck_id: UUID


@dataclass(frozen=True, slots=True)
class SuggestedTag:
    name: str
    score: float
    support: int


@dataclass(frozen=True, slots=True)
class SuggestedDeck:
    deck_id: UUID
    score: float
    support: int


@dataclass(frozen=True, slots=True)
class SuggestionAggregate:
    tags: tuple[SuggestedTag, ...]
    decks: tuple[SuggestedDeck, ...]


def _weighted(neighbors: Sequence[Neighbor]) -> list[tuple[Neighbor, float]]:
    """Return the neighbours worth voting, with a 0..1 relative weight."""
    if not neighbors:
        return []
    top = max(neighbor.score for neighbor in neighbors)
    if top < ABSOLUTE_FLOOR:
        return []
    floor = max(ABSOLUTE_FLOOR, top * RELATIVE_FLOOR)
    kept = [neighbor for neighbor in neighbors if neighbor.score >= floor]
    span = top - floor
    weighted: list[tuple[Neighbor, float]] = []
    for neighbor in kept:
        weight = 1.0 if span <= 0 else (neighbor.score - floor) / span
        if weight > 0:
            weighted.append((neighbor, weight))
    return weighted


def aggregate_suggestions(
    neighbors: Sequence[Neighbor],
    *,
    max_tags: int = MAX_TAGS,
    max_decks: int = MAX_DECKS,
) -> SuggestionAggregate:
    weighted = _weighted(neighbors)
    if not weighted:
        return SuggestionAggregate(tags=(), decks=())

    total_weight = sum(weight for _, weight in weighted)
    if total_weight <= 0:
        return SuggestionAggregate(tags=(), decks=())

    tag_weights: dict[str, float] = {}
    tag_support: dict[str, int] = {}
    deck_weights: dict[UUID, float] = {}
    deck_support: dict[UUID, int] = {}
    for neighbor, weight in weighted:
        for tag in {canonical_tag(name) for name in neighbor.tags if name.strip()}:
            tag_weights[tag] = tag_weights.get(tag, 0.0) + weight
            tag_support[tag] = tag_support.get(tag, 0) + 1
        deck_weights[neighbor.deck_id] = (
            deck_weights.get(neighbor.deck_id, 0.0) + weight
        )
        deck_support[neighbor.deck_id] = deck_support.get(neighbor.deck_id, 0) + 1

    small = len(weighted) <= SMALL_NEIGHBOURHOOD
    tags = [
        SuggestedTag(
            name=name,
            score=round(weight / total_weight, 3),
            support=tag_support[name],
        )
        for name, weight in tag_weights.items()
        if tag_support[name] >= MIN_TAG_SUPPORT
        or (small and tag_support[name] >= 1)
    ]
    tags.sort(key=lambda tag: (-tag.score, -tag.support, tag.name))

    decks = [
        SuggestedDeck(
            deck_id=deck_id,
            score=round(weight / total_weight, 3),
            support=deck_support[deck_id],
        )
        for deck_id, weight in deck_weights.items()
        if deck_support[deck_id] >= MIN_DECK_SUPPORT
        and weight / total_weight >= MIN_DECK_SHARE
    ]
    decks.sort(key=lambda deck: (-deck.score, -deck.support, str(deck.deck_id)))

    return SuggestionAggregate(
        tags=tuple(tags[:max_tags]),
        decks=tuple(decks[:max_decks]),
    )
