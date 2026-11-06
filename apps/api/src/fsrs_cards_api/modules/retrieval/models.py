"""Frozen models for local semantic retrieval."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from uuid import UUID

from .suggestions import SuggestedDeck, SuggestedTag


@dataclass(frozen=True, slots=True)
class StoredVector:
    note_id: UUID
    content_hash: str
    vector: tuple[float, ...]
    model_id: str


@dataclass(frozen=True, slots=True)
class RetrievalStatus:
    available: bool
    model_id: str | None
    dimension: int | None
    indexed: int
    total: int
    stale: int
    coverage: float


@dataclass(frozen=True, slots=True)
class RetrievalHit:
    note_id: UUID
    deck_id: UUID
    note_type_key: str
    fields: Mapping[str, str]
    tags: tuple[str, ...]
    score: float


@dataclass(frozen=True, slots=True)
class SearchResult:
    items: tuple[RetrievalHit, ...]
    matched: int
    indexed: int
    total: int
    coverage: float


@dataclass(frozen=True, slots=True)
class SuggestionResult:
    tags: tuple[SuggestedTag, ...]
    decks: tuple[SuggestedDeck, ...]
    indexed: int
    total: int
    coverage: float


@dataclass(frozen=True, slots=True)
class IndexBatchResult:
    processed: int
    indexed: int
    total: int
    remaining: int
    model_id: str
