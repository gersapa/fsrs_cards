"""Frozen models for local semantic retrieval."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from uuid import UUID

import numpy as np

from .suggestions import SuggestedDeck, SuggestedTag


@dataclass(frozen=True, slots=True)
class StoredVector:
    note_id: UUID
    content_hash: str
    # Store adapters hand over a zero-copy float32 view of the BLOB; the
    # indexing path may supply a tuple. Readers normalize with np.asarray.
    vector: Sequence[float] | np.ndarray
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


@dataclass(frozen=True, slots=True)
class IndexNotesResult:
    """Outcome of a targeted indexing request.

    ``processed`` counts vectors actually written; ``skipped`` counts requested
    ids that were already current, missing, or changed while embedding.
    """

    processed: int
    skipped: int
    model_id: str
