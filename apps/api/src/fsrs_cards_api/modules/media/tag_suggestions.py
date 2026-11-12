"""Read-only media-tag suggestions for one image."""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.shared.media_references import MediaContextNote

from .errors import MediaNotFound
from .models import MediaTagSuggestions, SemanticMediaResult
from .ports import MediaUnitOfWorkFactory, MediaUsagePort, SemanticMediaPort
from .tag_evidence import DEFAULT_LIMIT, suggest_media_tags

MAX_LIMIT = 20
NOTE_LIMIT = 5
NEARBY_CHARS = 160
MAX_QUERY_CHARS = 4_000
MIN_SEMANTIC_QUERY_CHARS = 8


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
        limit: int = DEFAULT_LIMIT,
    ) -> MediaTagSuggestions:
        capped = max(1, min(limit, MAX_LIMIT))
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
            note_limit=NOTE_LIMIT,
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
            and len(query) >= MIN_SEMANTIC_QUERY_CHARS
            and candidate_counts
        ):
            semantic_result = self._semantic.related_media(
                user_id,
                query,
                exclude_media_ids=context_media_ids,
                limit=50,
                min_score=0.30,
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
            excluded=current_tags,
            limit=capped,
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
