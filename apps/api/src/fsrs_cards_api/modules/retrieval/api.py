"""HTTP API for local semantic retrieval."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from fsrs_cards_api.modules.retrieval.models import (
    RetrievalHit,
    RetrievalStatus,
    SearchResult,
    SuggestionResult,
)
from fsrs_cards_api.modules.retrieval.schemas import (
    RetrievalHitOut,
    RetrievalIndexNotesOut,
    RetrievalIndexNotesSchema,
    RetrievalIndexOut,
    RetrievalIndexSchema,
    RetrievalSearchOut,
    RetrievalSearchSchema,
    RetrievalStatusOut,
    RetrievalSuggestedDeckOut,
    RetrievalSuggestedTagOut,
    RetrievalSuggestOut,
    RetrievalSuggestSchema,
)
from fsrs_cards_api.modules.retrieval.service import RetrievalService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1/retrieval", tags=["retrieval"])

UserDep = LocalUserDep


def _service(context: ContextDep) -> RetrievalService:
    return context.retrieval_service


ServiceDep = Annotated[RetrievalService, Depends(_service)]

_FIELD_CAP = 4_000


def _hit_out(hit: RetrievalHit) -> RetrievalHitOut:
    return RetrievalHitOut(
        note_id=hit.note_id,
        deck_id=hit.deck_id,
        note_type=hit.note_type_key,
        fields={
            name: value[:_FIELD_CAP] for name, value in hit.fields.items()
        },
        tags=list(hit.tags),
        score=hit.score,
    )


def _search_out(result: SearchResult) -> RetrievalSearchOut:
    return RetrievalSearchOut(
        items=[_hit_out(hit) for hit in result.items],
        matched=result.matched,
        indexed=result.indexed,
        total=result.total,
        coverage=result.coverage,
    )


def _suggest_out(result: SuggestionResult) -> RetrievalSuggestOut:
    return RetrievalSuggestOut(
        tags=[
            RetrievalSuggestedTagOut(
                name=tag.name, score=tag.score, support=tag.support
            )
            for tag in result.tags
        ],
        decks=[
            RetrievalSuggestedDeckOut(
                deck_id=deck.deck_id, score=deck.score, support=deck.support
            )
            for deck in result.decks
        ],
        indexed=result.indexed,
        total=result.total,
        coverage=result.coverage,
    )


def _status_out(status: RetrievalStatus) -> RetrievalStatusOut:
    return RetrievalStatusOut(
        available=status.available,
        model_id=status.model_id,
        dimension=status.dimension,
        indexed=status.indexed,
        total=status.total,
        stale=status.stale,
        coverage=status.coverage,
    )


@router.get("/status", response_model=RetrievalStatusOut)
def retrieval_status(
    user_id: UserDep,
    service: ServiceDep,
) -> RetrievalStatusOut:
    return _status_out(service.status(user_id))


@router.post("/search", response_model=RetrievalSearchOut)
def retrieval_search(
    body: RetrievalSearchSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> RetrievalSearchOut:
    result = service.search(
        user_id,
        query=body.query,
        note_id=body.note_id,
        filter_query=body.filter,
        limit=body.limit,
        min_score=body.min_score,
    )
    return _search_out(result)


@router.post("/suggest", response_model=RetrievalSuggestOut)
def retrieval_suggest(
    body: RetrievalSuggestSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> RetrievalSuggestOut:
    result = service.suggest(
        user_id,
        note_type_key=body.note_type,
        fields=body.fields,
        limit=body.limit,
    )
    return _suggest_out(result)


@router.post("/index", response_model=RetrievalIndexOut)
def retrieval_index(
    body: RetrievalIndexSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> RetrievalIndexOut:
    result = service.index_batch(user_id, limit=body.limit)
    return RetrievalIndexOut(
        processed=result.processed,
        indexed=result.indexed,
        total=result.total,
        remaining=result.remaining,
        model_id=result.model_id,
    )


@router.post("/index-notes", response_model=RetrievalIndexNotesOut)
def retrieval_index_notes(
    body: RetrievalIndexNotesSchema,
    user_id: UserDep,
    service: ServiceDep,
) -> RetrievalIndexNotesOut:
    result = service.index_notes(user_id, body.note_ids)
    return RetrievalIndexNotesOut(
        processed=result.processed,
        skipped=result.skipped,
        model_id=result.model_id,
    )


@router.post("/rebuild", response_model=RetrievalStatusOut)
def retrieval_rebuild(
    user_id: UserDep,
    service: ServiceDep,
) -> RetrievalStatusOut:
    return _status_out(service.rebuild(user_id))
