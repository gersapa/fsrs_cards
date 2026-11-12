"""Semantic media candidates from retrieval search results."""

from __future__ import annotations

from uuid import uuid4

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.infrastructure.retrieval.media_tag_suggestions import (
    RetrievalMediaSemantic,
)
from fsrs_cards_api.modules.retrieval.errors import RetrievalUnavailable
from fsrs_cards_api.modules.retrieval.models import RetrievalHit, SearchResult

USER = UserId(uuid4())
DECK = uuid4()
FIRST = uuid4()
SECOND = uuid4()


def _hit(media_ids: tuple[object, ...], score: float) -> RetrievalHit:
    refs = " ".join(f"media:{media_id}" for media_id in media_ids)
    return RetrievalHit(
        note_id=uuid4(),
        deck_id=DECK,
        note_type_key="basic",
        fields={"front": refs},
        tags=(),
        score=score,
    )


class FakeRetrieval:
    def __init__(self, result: SearchResult) -> None:
        self.result = result
        self.calls: list[dict[str, object]] = []

    def search(self, user_id: UserId, **kwargs: object) -> SearchResult:
        self.calls.append(kwargs)
        return self.result


def test_related_media_weights_notes_and_excludes_context() -> None:
    retrieval = FakeRetrieval(
        SearchResult(
            items=(
                _hit((FIRST, SECOND), 0.8),
                _hit((FIRST,), 0.4),
            ),
            matched=2,
            indexed=10,
            total=10,
            coverage=1.0,
        )
    )
    semantic = RetrievalMediaSemantic(retrieval)  # type: ignore[arg-type]

    result = semantic.related_media(
        USER,
        "heart anatomy",
        exclude_media_ids={SECOND},
    )

    assert result is not None
    assert [(item.media_id, item.weight) for item in result.candidates] == [
        (FIRST, 1.2000000000000002),
    ]
    assert (result.indexed, result.total, result.coverage) == (10, 10, 1.0)
    assert retrieval.calls[0]["min_score"] == 0.30


def test_related_media_degrades_on_unavailable_or_thin_index() -> None:
    class Unavailable:
        def search(self, user_id: UserId, **kwargs: object) -> SearchResult:
            raise RetrievalUnavailable("no model")

    assert (
        RetrievalMediaSemantic(Unavailable()).related_media(  # type: ignore[arg-type]
            USER,
            "heart anatomy",
            exclude_media_ids=set(),
        )
        is None
    )

    thin = FakeRetrieval(
        SearchResult(
            items=(_hit((FIRST,), 0.8),),
            matched=1,
            indexed=1,
            total=10,
            coverage=0.1,
        )
    )
    assert (
        RetrievalMediaSemantic(thin).related_media(  # type: ignore[arg-type]
            USER,
            "heart anatomy",
            exclude_media_ids=set(),
        )
        is None
    )


def test_related_media_returns_none_for_blank_query() -> None:
    retrieval = FakeRetrieval(
        SearchResult(items=(), matched=0, indexed=10, total=10, coverage=1.0)
    )
    assert (
        RetrievalMediaSemantic(retrieval).related_media(  # type: ignore[arg-type]
            USER,
            "   ",
            exclude_media_ids=set(),
        )
        is None
    )
