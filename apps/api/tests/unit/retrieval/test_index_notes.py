"""Targeted indexing, the per-user guard, and hash-only status reads."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import NoteIndexDocument
from fsrs_cards_api.modules.retrieval.errors import RetrievalBusy, RetrievalError
from fsrs_cards_api.modules.retrieval.models import StoredVector
from fsrs_cards_api.modules.retrieval.service import RetrievalService

USER = UserId(UUID("00000000-0000-0000-0000-000000000001"))
MODEL = "test-model"


class _Clock(Clock):
    def now_utc(self) -> datetime:
        return datetime.now(UTC)


def _doc(note_id: UUID, content_hash: str, text: str = "text") -> NoteIndexDocument:
    return NoteIndexDocument(
        note_id=note_id,
        note_type_key="basic",
        deck_id=uuid4(),
        fields={"front": text},
        index_fields={"front": text},
        tags=(),
        content_hash=content_hash,
    )


class _Content:
    def __init__(self) -> None:
        self.documents: dict[UUID, NoteIndexDocument] = {}
        self.hashes: dict[UUID, str] = {}

    def add(self, doc: NoteIndexDocument) -> None:
        self.documents[doc.note_id] = doc
        self.hashes[doc.note_id] = doc.content_hash

    def retrieval_hashes(self, user_id: UserId) -> dict[UUID, str]:
        return dict(self.hashes)

    def get_index_documents(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
    ) -> dict[UUID, NoteIndexDocument]:
        return {
            note_id: self.documents[note_id]
            for note_id in note_ids
            if note_id in self.documents
        }


class _Store:
    def __init__(self) -> None:
        self.signatures_by_note: dict[UUID, str] = {}
        self.upserts: list[list[StoredVector]] = []
        self.prunes = 0
        self.vector_reads = 0

    def signatures(
        self,
        user_id: UserId,
        model_id: str,
        note_ids: Sequence[UUID] | None = None,
    ) -> Mapping[UUID, str]:
        if note_ids is None:
            return dict(self.signatures_by_note)
        return {
            note_id: self.signatures_by_note[note_id]
            for note_id in note_ids
            if note_id in self.signatures_by_note
        }

    def vectors(
        self,
        user_id: UserId,
        model_id: str,
    ) -> Mapping[UUID, StoredVector]:
        self.vector_reads += 1
        raise AssertionError("indexing must not load vector payloads")

    def upsert(self, user_id: UserId, vectors: Sequence[StoredVector]) -> None:
        batch = list(vectors)
        self.upserts.append(batch)
        for vector in batch:
            self.signatures_by_note[vector.note_id] = vector.content_hash

    def clear(self, user_id: UserId) -> None:
        self.signatures_by_note.clear()

    def delete_notes(self, user_id: UserId, note_ids: Sequence[UUID]) -> int:
        return 0

    def count(self, user_id: UserId, model_id: str) -> int:
        return len(self.signatures_by_note)

    def prune_other_models(self, user_id: UserId, keep_model_id: str) -> int:
        self.prunes += 1
        return 0


class _Embedder:
    model_id = MODEL
    dimension = 3

    def __init__(self, on_embed=None) -> None:
        self.calls: list[tuple[str, ...]] = []
        self.on_embed = on_embed

    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: str = "query",
    ) -> list[list[float]]:
        self.calls.append(tuple(texts))
        if self.on_embed is not None:
            self.on_embed()
        return [[0.1, 0.2, 0.3] for _ in texts]


def _service(
    content: _Content,
    store: _Store,
    embedder: _Embedder,
) -> RetrievalService:
    return RetrievalService(content, store, embedder, _Clock())


def test_index_notes_embeds_only_stale_and_is_idempotent() -> None:
    content, store, embedder = _Content(), _Store(), _Embedder()
    current, stale = uuid4(), uuid4()
    content.add(_doc(current, "current-hash", "current"))
    content.add(_doc(stale, "stale-hash", "stale"))
    store.signatures_by_note[current] = "current-hash"

    service = _service(content, store, embedder)
    result = service.index_notes(USER, [current, stale])

    assert (result.processed, result.skipped) == (1, 1)
    assert embedder.calls == [("basic\nfront: stale",)]
    assert store.upserts[0][0].note_id == stale

    again = service.index_notes(USER, [current, stale])
    assert (again.processed, again.skipped) == (0, 2)


def test_index_notes_skips_a_document_changed_while_embedding() -> None:
    content, store = _Content(), _Store()
    note_id = uuid4()
    content.add(_doc(note_id, "old-hash", "old"))
    original = content.documents[note_id]

    def mutate() -> None:
        content.documents[note_id] = _doc(note_id, "new-hash", "new")

    embedder = _Embedder(on_embed=mutate)
    service = _service(content, store, embedder)

    result = service.index_notes(USER, [note_id])

    assert (result.processed, result.skipped) == (0, 1)
    assert store.upserts == []
    assert original.content_hash == "old-hash"


def test_index_prunes_other_models_once_per_user_and_model() -> None:
    content, store, embedder = _Content(), _Store(), _Embedder()
    note_id = uuid4()
    content.add(_doc(note_id, "hash"))
    store.signatures_by_note[note_id] = "hash"

    service = _service(content, store, embedder)
    service.index_notes(USER, [note_id])
    service.index_notes(USER, [note_id])

    assert store.prunes == 1


def test_status_and_empty_batches_do_not_read_vectors() -> None:
    content, store, embedder = _Content(), _Store(), _Embedder()
    note_id = uuid4()
    content.add(_doc(note_id, "hash"))
    store.signatures_by_note[note_id] = "hash"

    service = _service(content, store, embedder)
    status = service.status(USER)
    batch = service.index_batch(USER)

    assert (status.indexed, status.stale) == (1, 0)
    assert (batch.processed, batch.remaining) == (0, 0)
    assert store.vector_reads == 0


def test_index_rejects_a_second_request_for_the_same_user() -> None:
    content, store, embedder = _Content(), _Store(), _Embedder()
    note_id = uuid4()
    content.add(_doc(note_id, "hash"))
    service = _service(content, store, embedder)

    with service._index_guard(USER):
        with pytest.raises(RetrievalBusy):
            service.index_notes(USER, [note_id])


def test_index_rejects_an_unexpected_vector_dimension() -> None:
    content, store = _Content(), _Store()
    note_id = uuid4()
    content.add(_doc(note_id, "hash"))

    class _WrongDimension(_Embedder):
        def embed(self, texts, *, purpose="query"):
            return [[0.1, 0.2] for _ in texts]

    service = _service(content, store, _WrongDimension())

    with pytest.raises(RetrievalError):
        service.index_notes(USER, [note_id])
