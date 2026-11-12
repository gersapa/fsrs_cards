"""Semantic media candidates from the local note index.

The adapter returns media ids, not tags: the media module owns the tag
vocabulary and maps these ids itself. A missing model or a thin index simply
disables the semantic tier; lexical evidence still works.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Collection
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.media.models import (
    SemanticMediaCandidate,
    SemanticMediaResult,
)
from fsrs_cards_api.modules.retrieval.errors import (
    RetrievalError,
    RetrievalUnavailable,
)
from fsrs_cards_api.modules.retrieval.service import RetrievalService
from fsrs_cards_api.shared.media_references import media_ids_in_fields

MIN_INDEXED_NOTES = 5
MIN_COVERAGE = 0.5
MAX_QUERY_CHARS = 4_000


class RetrievalMediaSemantic:
    def __init__(
        self,
        retrieval: RetrievalService,
        *,
        limit: int = 50,
        min_score: float = 0.30,
    ) -> None:
        self._retrieval = retrieval
        self._limit = limit
        self._min_score = min_score

    def related_media(
        self,
        user_id: UserId,
        query: str,
        *,
        exclude_media_ids: Collection[UUID],
        limit: int | None = None,
        min_score: float | None = None,
    ) -> SemanticMediaResult | None:
        text = query.strip()[:MAX_QUERY_CHARS]
        if not text:
            return None
        try:
            result = self._retrieval.search(
                user_id,
                query=text,
                limit=min(self._limit, limit or self._limit),
                min_score=self._min_score if min_score is None else min_score,
            )
        except (RetrievalUnavailable, RetrievalError):
            return None
        if result.indexed < MIN_INDEXED_NOTES or result.coverage < MIN_COVERAGE:
            return None

        excluded = set(exclude_media_ids)
        weights: dict[UUID, float] = defaultdict(float)
        for hit in result.items:
            media_ids = media_ids_in_fields(hit.fields) - excluded
            if not media_ids:
                continue
            weight = hit.score / len(media_ids)
            for media_id in media_ids:
                weights[media_id] += weight
        candidates = tuple(
            SemanticMediaCandidate(media_id=media_id, weight=weight)
            for media_id, weight in sorted(
                weights.items(),
                key=lambda item: (-item[1], str(item[0])),
            )
        )
        return SemanticMediaResult(
            candidates=candidates,
            indexed=result.indexed,
            total=result.total,
            coverage=result.coverage,
        )
