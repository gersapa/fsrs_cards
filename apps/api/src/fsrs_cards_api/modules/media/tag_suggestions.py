"""Read-only media-tag suggestions for one image."""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.shared.media_references import MediaContextNote

from .errors import MediaNotFound
from .models import MediaTagSuggestions, SemanticMediaResult
from .ports import MediaUnitOfWorkFactory, MediaUsagePort, SemanticMediaPort
from .tag_evidence import DEFAULT_LIMIT, SEMANTIC_ONLY_LIMIT, suggest_media_tags

MAX_LIMIT = 20
MAX_SEMANTIC_LIMIT = 5
MAX_NOTE_LIMIT = 10
DEFAULT_SEMANTIC_MIN_SCORE = 0.30
NEARBY_CHARS = 160
MAX_QUERY_CHARS = 4_000
MIN_SEMANTIC_QUERY_CHARS = 8


@dataclass(frozen=True, slots=True)
class MediaTagSuggestionOptions:
    limit: int = DEFAULT_LIMIT
    semantic: bool = True
    semantic_min_score: float = DEFAULT_SEMANTIC_MIN_SCORE
    semantic_limit: int = SEMANTIC_ONLY_LIMIT
    note_limit: int = 5

    def normalized(self) -> MediaTagSuggestionOptions:
        return MediaTagSuggestionOptions(
            limit=max(1, min(self.limit, MAX_LIMIT)),
            semantic=self.semantic,
            semantic_min_score=max(0.0, min(self.semantic_min_score, 1.0)),
            semantic_limit=max(0, min(self.semantic_limit, MAX_SEMANTIC_LIMIT)),
            note_limit=max(1, min(self.note_limit, MAX_NOTE_LIMIT)),
        )


class MediaTagSuggestionService:
    def __init__(
        self,
        uow_factory: MediaUnitOfWorkFactory,
        usage: MediaUsagePort,
        semantic: SemanticMediaPort | None = None,
    ) -> None:
        self._uow = uow_factory
        self._usage = usage
        self._semantic = semantic

    def suggest(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        options: MediaTagSuggestionOptions | None = None,
    ) -> MediaTagSuggestions:
        effective = (options or MediaTagSuggestionOptions()).normalized()
        with self._uow() as uow:
            metadata = uow.media.get_metadata(user_id, media_id)
            if metadata is None:
                raise MediaNotFound(media_id)
            tags_by_media: Mapping[UUID, tuple[str, ...]] = uow.media.list_tags(
                user_id
            )
        current_tags = tags_by_media.get(media_id, ())
        candidate_counts = Counter(
            tag for tags in tags_by_media.values() for tag in tags
        )
        for tag in current_tags:
            candidate_counts.pop(tag, None)

        notes = self._usage.tag_context(
            user_id,
            media_id,
            note_limit=effective.note_limit,
            nearby_chars=NEARBY_CHARS,
        )
        cooccurrence: Counter[str] = Counter()
        context_media_ids: set[UUID] = {media_id}
        for note in notes:
            context_media_ids.update(note.media_ids)
            note_tags = {
                tag
                for other_media_id in note.media_ids
                if other_media_id != media_id
                for tag in tags_by_media.get(other_media_id, ())
                if tag in candidate_counts
            }
            cooccurrence.update(note_tags)

        semantic: dict[str, tuple[float, int]] | None = None
        semantic_result: SemanticMediaResult | None = None
        query = _semantic_query(metadata.original_name, notes)
        if (
            self._semantic is not None
            and effective.semantic
            and effective.semantic_limit > 0
            and len(query) >= MIN_SEMANTIC_QUERY_CHARS
            and candidate_counts
        ):
            semantic_result = self._semantic.related_media(
                user_id,
                query,
                exclude_media_ids=context_media_ids,
                limit=50,
                min_score=effective.semantic_min_score,
            )
            if semantic_result is not None:
                semantic = _semantic_votes(
                    semantic_result,
                    tags_by_media,
                    candidate_counts,
                )

        items = suggest_media_tags(
            title=metadata.original_name,
            mentions=tuple(
                mention for note in notes for mention in note.mentions
            ),
            note_tags=tuple(tag for note in notes for tag in note.tags),
            cooccurrence=cooccurrence,
            candidate_counts=candidate_counts,
            semantic=semantic,
            semantic_media_count=(
                0
                if semantic_result is None
                else len(semantic_result.candidates)
            ),
            semantic_limit=effective.semantic_limit,
            excluded=current_tags,
            limit=effective.limit,
        )
        return MediaTagSuggestions(
            items=items,
            mode="hybrid" if semantic else "lexical",
            indexed=0 if semantic_result is None else semantic_result.indexed,
            total=0 if semantic_result is None else semantic_result.total,
            coverage=0.0 if semantic_result is None else semantic_result.coverage,
        )


def _semantic_query(
    original_name: str,
    notes: tuple[MediaContextNote, ...],
) -> str:
    parts = [original_name]
    for note in notes:
        parts.extend(mention.text for mention in note.mentions)
        parts.extend(note.tags)
    return "\n".join(parts)[:MAX_QUERY_CHARS]


def _semantic_votes(
    result: SemanticMediaResult,
    tags_by_media: Mapping[UUID, tuple[str, ...]],
    candidate_counts: Mapping[str, int],
) -> dict[str, tuple[float, int]]:
    total = sum(candidate.weight for candidate in result.candidates)
    if total <= 0:
        return {}
    weights: dict[str, float] = {}
    support: Counter[str] = Counter()
    for candidate in result.candidates:
        for tag in set(tags_by_media.get(candidate.media_id, ())):
            if tag not in candidate_counts:
                continue
            weights[tag] = weights.get(tag, 0.0) + candidate.weight
            support[tag] += 1
    return {
        tag: (min(1.0, weight / total), support[tag])
        for tag, weight in weights.items()
    }
