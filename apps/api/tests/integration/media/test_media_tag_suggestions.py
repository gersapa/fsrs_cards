"""Media tag suggestions from title, note context, and optional semantics."""

from __future__ import annotations

from collections.abc import Collection
from uuid import UUID

import pytest
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.infrastructure.media.unit_of_work import (
    SqlMediaUnitOfWorkFactory,
)
from fsrs_cards_api.modules.content.media_usage import ContentMediaUsageService
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.media.errors import MediaNotFound
from fsrs_cards_api.modules.media.models import (
    SemanticMediaCandidate,
    SemanticMediaResult,
)
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.modules.media.tag_suggestions import (
    MediaTagSuggestionOptions,
    MediaTagSuggestionService,
)
from tests.support import JPEG_1X1, PNG_1X1


class FakeSemantic:
    def __init__(self, result: SemanticMediaResult | None) -> None:
        self._result = result
        self.queries: list[str] = []
        self.excluded: list[set[UUID]] = []

    def related_media(
        self,
        user_id: UserId,
        query: str,
        *,
        exclude_media_ids: Collection[UUID],
        limit: int = 50,
        min_score: float = 0.30,
    ) -> SemanticMediaResult | None:
        self.queries.append(query)
        self.excluded.append(set(exclude_media_ids))
        return self._result


def _service(
    context: AppContext,
    semantic: FakeSemantic | None = None,
    usage: ContentMediaUsageService | None = None,
) -> MediaTagSuggestionService:
    return MediaTagSuggestionService(
        SqlMediaUnitOfWorkFactory(
            context.media_store.session_factory,
            context.media_store.blob_store,
        ),
        usage
        or ContentMediaUsageService(
            SqlContentUnitOfWorkFactory(context.session_factory)
        ),
        semantic,
    )


def _note_with_two_media(
    content: ContentService,
    user: UserId,
    first: UUID,
    second: UUID,
) -> None:
    deck = content.list_decks(user)[0]
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={
                "front": f"Cardiac ventricles ![heart](media:{first})",
                "back": f"![other](media:{second})",
            },
            tags=("cardiology",),
        ),
    )


def test_lexical_and_context_suggestions_exclude_current_tags(
    context: AppContext,
    user: UserId,
) -> None:
    media: MediaService = context.media_service
    content: ContentService = context.content_service
    target = media.upload(user, PNG_1X1, "heart_chambers.png")
    other = media.upload(user, JPEG_1X1, "other.jpg")
    media.update_media(user, target.media_id, tags=["existing"])
    media.update_media(
        user,
        other.media_id,
        tags=["anatomy", "cardiology", "heart"],
    )
    _note_with_two_media(content, user, target.media_id, other.media_id)

    result = _service(context).suggest(user, target.media_id)

    assert result.mode == "lexical"
    assert [item.tag for item in result.items] == [
        "heart",
        "cardiology",
        "anatomy",
    ]
    assert result.items[0].tier == "named"
    assert result.items[0].reason == "alt"
    assert result.items[1].tier == "curated"
    assert result.items[1].reason == "note_tag"
    assert result.items[2].tier == "cooccurrence"
    assert "existing" not in {item.tag for item in result.items}


def test_semantic_media_tags_are_mapped_and_reported(
    context: AppContext,
    user: UserId,
) -> None:
    media: MediaService = context.media_service
    target = media.upload(user, PNG_1X1, "mystery.png")
    related = media.upload(user, JPEG_1X1, "related.jpg")
    media.update_media(user, related.media_id, tags=["physiology"])
    semantic = FakeSemantic(
        SemanticMediaResult(
            candidates=(
                SemanticMediaCandidate(media_id=related.media_id, weight=0.8),
            ),
            indexed=10,
            total=10,
            coverage=1.0,
        )
    )

    result = _service(context, semantic).suggest(user, target.media_id)

    assert result.mode == "hybrid"
    assert (result.indexed, result.total, result.coverage) == (10, 10, 1.0)
    assert [(item.tag, item.tier, item.reason) for item in result.items] == [
        ("physiology", "semantic", "similar_notes")
    ]
    assert semantic.queries and "mystery.png" in semantic.queries[0]
    assert target.media_id in semantic.excluded[0]


def test_missing_or_recycled_media_is_not_found(
    context: AppContext,
    user: UserId,
) -> None:
    media: MediaService = context.media_service
    media_item = media.upload(user, PNG_1X1, "gone.png")
    media.delete_media(user, media_item.media_id)

    with pytest.raises(MediaNotFound):
        _service(context).suggest(user, media_item.media_id)


def test_options_skip_semantic_and_forward_context_limit(
    context: AppContext,
    user: UserId,
) -> None:
    media: MediaService = context.media_service
    target = media.upload(user, PNG_1X1, "options.png")
    semantic = FakeSemantic(
        SemanticMediaResult(
            candidates=(),
            indexed=10,
            total=10,
            coverage=1.0,
        )
    )
    service = _service(context, semantic)

    result = service.suggest(
        user,
        target.media_id,
        options=MediaTagSuggestionOptions(
            semantic=False,
            semantic_limit=0,
            note_limit=1,
            limit=4,
        ),
    )

    assert result.mode == "lexical"
    assert semantic.queries == []


class RecordingUsage(ContentMediaUsageService):
    def __init__(self, *args: object, **kwargs: object) -> None:
        super().__init__(*args, **kwargs)  # type: ignore[arg-type]
        self.note_limits: list[int] = []

    def tag_context(  # type: ignore[override]
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        note_limit: int = 5,
        nearby_chars: int = 160,
    ):
        self.note_limits.append(note_limit)
        return super().tag_context(
            user_id,
            media_id,
            note_limit=note_limit,
            nearby_chars=nearby_chars,
        )


def test_context_note_limit_is_forwarded(
    context: AppContext,
    user: UserId,
) -> None:
    media: MediaService = context.media_service
    target = media.upload(user, PNG_1X1, "context-limit.png")
    usage = RecordingUsage(
        SqlContentUnitOfWorkFactory(context.session_factory)
    )

    _service(context, usage=usage).suggest(
        user,
        target.media_id,
        options=MediaTagSuggestionOptions(note_limit=2),
    )

    assert usage.note_limits[-1] == 2
