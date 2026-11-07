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
from fsrs_cards_api.modules.content.suggestion_settings import (
    DEFAULT_DECK_MIN_SIMILARITY,
    DEFAULT_MAX_DECKS,
    DEFAULT_MAX_TAGS,
    DEFAULT_TAG_MIN_SIMILARITY,
    MAX_MAX_DECKS,
    MAX_MAX_TAGS,
)

# A draft shorter than this is not worth embedding.
MIN_DRAFT_CHARS = 8
# A tag needs at least two neighbours, unless the neighbourhood is tiny.
MIN_TAG_SUPPORT = 2
SMALL_NEIGHBOURHOOD = 3
# A deck needs at least two supporting neighbours; the configured cap and
# weighted ordering limit the hint list.
MIN_DECK_SUPPORT = 2
# The suggestion request considers a wide neighbourhood so tag support is not lost
# just below a smaller window; the response still returns only the configured
# maximum number of tags and decks.
MAX_SUGGEST_NEIGHBOURS = 100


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


def _weighted(
    neighbors: Sequence[Neighbor],
    min_similarity: float,
) -> list[tuple[Neighbor, float]]:
    """Return neighbours at or above the absolute floor with 0..1 weights."""
    kept = [
        neighbor
        for neighbor in neighbors
        if neighbor.score >= min_similarity
    ]
    if not kept:
        return []
    top = max(neighbor.score for neighbor in kept)
    span = top - min_similarity
    weighted: list[tuple[Neighbor, float]] = []
    for neighbor in kept:
        weight = 1.0 if span <= 0 else (neighbor.score - min_similarity) / span
        if weight > 0:
            weighted.append((neighbor, weight))
    return weighted


def _tags(
    weighted: Sequence[tuple[Neighbor, float]],
    max_tags: int,
) -> tuple[SuggestedTag, ...]:
    if not weighted:
        return ()
    total_weight = sum(weight for _, weight in weighted)
    if total_weight <= 0:
        return ()
    tag_weights: dict[str, float] = {}
    tag_support: dict[str, int] = {}
    for neighbor, weight in weighted:
        for tag in {
            canonical_tag(name) for name in neighbor.tags if name.strip()
        }:
            tag_weights[tag] = tag_weights.get(tag, 0.0) + weight
            tag_support[tag] = tag_support.get(tag, 0) + 1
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
    return tuple(tags[: max(0, min(max_tags, MAX_MAX_TAGS))])


def _decks(
    weighted: Sequence[tuple[Neighbor, float]],
    max_decks: int,
) -> tuple[SuggestedDeck, ...]:
    if not weighted:
        return ()
    total_weight = sum(weight for _, weight in weighted)
    if total_weight <= 0:
        return ()
    deck_weights: dict[UUID, float] = {}
    deck_support: dict[UUID, int] = {}
    for neighbor, weight in weighted:
        deck_weights[neighbor.deck_id] = (
            deck_weights.get(neighbor.deck_id, 0.0) + weight
        )
        deck_support[neighbor.deck_id] = (
            deck_support.get(neighbor.deck_id, 0) + 1
        )
    decks = [
        SuggestedDeck(
            deck_id=deck_id,
            score=round(weight / total_weight, 3),
            support=deck_support[deck_id],
        )
        for deck_id, weight in deck_weights.items()
        if deck_support[deck_id] >= MIN_DECK_SUPPORT
    ]
    decks.sort(key=lambda deck: (-deck.score, -deck.support, str(deck.deck_id)))
    return tuple(decks[: max(0, min(max_decks, MAX_MAX_DECKS))])


def aggregate_suggestions(
    neighbors: Sequence[Neighbor],
    *,
    max_tags: int = DEFAULT_MAX_TAGS,
    max_decks: int = DEFAULT_MAX_DECKS,
    tag_min_similarity: float = DEFAULT_TAG_MIN_SIMILARITY,
    deck_min_similarity: float = DEFAULT_DECK_MIN_SIMILARITY,
) -> SuggestionAggregate:
    # Tags and decks may use different minimum similarities, so they vote over
    # independent neighbourhoods and totals. A high tag floor must not suppress
    # decks (or the reverse).
    tag_weighted = _weighted(neighbors, tag_min_similarity)
    deck_weighted = _weighted(neighbors, deck_min_similarity)
    return SuggestionAggregate(
        tags=_tags(tag_weighted, max_tags),
        decks=_decks(deck_weighted, max_decks),
    )
