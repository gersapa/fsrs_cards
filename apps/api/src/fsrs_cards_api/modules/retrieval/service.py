"""Local semantic retrieval: index notes and rank them by cosine similarity.

The service reuses the content module's notes and search grammar. It never
writes a note; the vector store is a derived cache that can be rebuilt.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Iterable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from typing import Literal
from uuid import UUID

import numpy as np
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import ContentError
from fsrs_cards_api.modules.content.models import NoteIndexDocument
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.shared.generation import retrieval_generation

from .errors import RetrievalBusy, RetrievalError, RetrievalUnavailable
from .models import (
    IndexBatchResult,
    IndexNotesResult,
    RetrievalHit,
    RetrievalStatus,
    SearchResult,
    StoredVector,
    SuggestionResult,
)
from .ports import RetrievalStore, TextEmbedder
from .schemas import RETRIEVAL_MAX_LIMIT
from .suggestions import (
    MAX_SUGGEST_NEIGHBOURS,
    MIN_DRAFT_CHARS,
    Neighbor,
    aggregate_suggestions,
)

MAX_EMBED_CHARS = 8_000
MAX_INDEX_BATCH = 200
MAX_INDEX_NOTES = 200

logger = logging.getLogger(__name__)


def _compose_document(
    note_type_key: str,
    fields: Iterable[tuple[str, str]],
    tags: Sequence[str] = (),
) -> str:
    """Build the text an index row or a draft is embedded from."""
    parts = [note_type_key.replace("_", " ")]
    for name, value in fields:
        if value.strip():
            parts.append(f"{name}: {value}")
    if tags:
        parts.append("tags: " + ", ".join(tags))
    return "\n".join(parts)[:MAX_EMBED_CHARS]


def _document_text(doc: NoteIndexDocument) -> str:
    return _compose_document(doc.note_type_key, doc.index_fields.items(), doc.tags)


def _rank(
    query_vector: np.ndarray,
    vectors: Mapping[UUID, StoredVector],
    candidate_ids: set[UUID],
) -> list[tuple[float, UUID]]:
    """Cosine-rank candidates; stored vectors are already L2-normalized."""
    ranked: list[tuple[float, UUID]] = []
    skipped = 0
    for candidate in candidate_ids:
        stored = vectors.get(candidate)
        if stored is None:
            continue
        vector = np.asarray(stored.vector, dtype=np.float32)
        if vector.shape != query_vector.shape:
            skipped += 1
            continue
        ranked.append((float(np.dot(query_vector, vector)), candidate))
    if skipped:
        logger.warning(
            "Skipped %d stored vector(s) with an unexpected dimension; "
            "rebuild the retrieval index.",
            skipped,
        )
    ranked.sort(key=lambda row: (-row[0], str(row[1])))
    return ranked


def _normalize(vector: Sequence[float] | np.ndarray) -> np.ndarray:
    array = np.asarray(vector, dtype=np.float32)
    norm = float(np.linalg.norm(array))
    return array / norm if norm > 0 else array


class RetrievalService:
    def __init__(
        self,
        content: ContentService,
        store: RetrievalStore,
        embedder: TextEmbedder | None,
        clock: Clock,
    ) -> None:
        self._content = content
        self._store = store
        self._embedder = embedder
        self._clock = clock
        self._index_locks: dict[UserId, threading.Lock] = {}
        self._index_locks_guard = threading.Lock()
        self._pruned_models: set[tuple[UserId, str]] = set()
        self._vector_cache: dict[
            tuple[UserId, str, int], Mapping[UUID, StoredVector]
        ] = {}
        self._vector_cache_guard = threading.Lock()

    def _vectors(
        self,
        user_id: UserId,
        model_id: str,
    ) -> Mapping[UUID, StoredVector]:
        key = (user_id, model_id, retrieval_generation())
        with self._vector_cache_guard:
            cached = self._vector_cache.get(key)
        if cached is not None:
            return cached
        vectors = self._store.vectors(user_id, model_id)
        with self._vector_cache_guard:
            if len(self._vector_cache) >= 8:
                self._vector_cache.clear()
            self._vector_cache[key] = vectors
        return vectors

    @property
    def model_id(self) -> str | None:
        return self._embedder.model_id if self._embedder is not None else None

    @contextmanager
    def _index_guard(self, user_id: UserId) -> Iterator[None]:
        """Serialize index writes per user without blocking searches.

        The lock is a duplicate-work guard, not a cross-process correctness
        mechanism. A concurrent last-write-wins upsert remains possible and is
        healed by the next status or batch.
        """
        with self._index_locks_guard:
            lock = self._index_locks.setdefault(user_id, threading.Lock())
        if not lock.acquire(blocking=False):
            raise RetrievalBusy(
                "another semantic indexing request is already running"
            )
        try:
            yield
        finally:
            lock.release()

    def _prune_once(self, user_id: UserId, model_id: str) -> None:
        key = (user_id, model_id)
        if key in self._pruned_models:
            return
        self._store.prune_other_models(user_id, model_id)
        self._pruned_models.add(key)

    def _embed_and_store(
        self,
        user_id: UserId,
        docs: Sequence[NoteIndexDocument],
    ) -> set[UUID]:
        """Embed documents and upsert them only if their text is still current.

        Re-reading after embedding implements the compare-and-set intent of
        ADR 0061 without an atomic store predicate: a note edited while its
        vector was being built is skipped and picked up by the next pass.
        Returns the ids actually written.
        """
        if not docs:
            return set()
        embedder = self._require_embedder()
        embeddings = self._embed(
            embedder,
            [_document_text(doc) for doc in docs],
            purpose="index",
        )
        if len(embeddings) != len(docs) or any(
            len(vector) != embedder.dimension for vector in embeddings
        ):
            raise RetrievalError(
                "the local embedding model returned an unexpected "
                f"vector dimension (expected {embedder.dimension})"
            )
        current = self._content.get_index_documents(
            user_id,
            [doc.note_id for doc in docs],
        )
        written: list[StoredVector] = []
        for doc, vector in zip(docs, embeddings, strict=True):
            latest = current.get(doc.note_id)
            if latest is None or latest.content_hash != doc.content_hash:
                continue
            written.append(
                StoredVector(
                    note_id=doc.note_id,
                    content_hash=doc.content_hash,
                    vector=np.asarray(vector, dtype=np.float32),
                    model_id=embedder.model_id,
                )
            )
        if written:
            self._store.upsert(user_id, written)
        return {vector.note_id for vector in written}

    # -- status and indexing ----------------------------------------------

    def status(self, user_id: UserId) -> RetrievalStatus:
        hashes = self._content.retrieval_hashes(user_id)
        total = len(hashes)
        if self._embedder is None:
            return RetrievalStatus(
                available=False,
                model_id=None,
                dimension=None,
                indexed=0,
                total=total,
                stale=total,
                coverage=0.0,
            )
        signatures = self._store.signatures(user_id, self._embedder.model_id)
        indexed = sum(
            1
            for note_id, content_hash in hashes.items()
            if signatures.get(note_id) == content_hash
        )
        return RetrievalStatus(
            available=True,
            model_id=self._embedder.model_id,
            dimension=self._embedder.dimension,
            indexed=indexed,
            total=total,
            stale=max(0, total - indexed),
            coverage=indexed / total if total else 0.0,
        )

    def index_batch(
        self,
        user_id: UserId,
        *,
        limit: int = 100,
    ) -> IndexBatchResult:
        embedder = self._require_embedder()
        batch_limit = max(1, min(limit, MAX_INDEX_BATCH))
        with self._index_guard(user_id):
            hashes = self._content.retrieval_hashes(user_id)
            signatures = self._store.signatures(user_id, embedder.model_id)
            stale_ids = [
                note_id
                for note_id, content_hash in hashes.items()
                if signatures.get(note_id) != content_hash
            ]
            batch_ids = stale_ids[:batch_limit]
            documents = self._content.get_index_documents(user_id, batch_ids)
            docs = [
                documents[note_id]
                for note_id in batch_ids
                if note_id in documents
            ]
            written = self._embed_and_store(user_id, docs)
            self._prune_once(user_id, embedder.model_id)
            signatures = self._store.signatures(user_id, embedder.model_id)
            indexed = sum(
                1
                for note_id, content_hash in hashes.items()
                if signatures.get(note_id) == content_hash
            )
        return IndexBatchResult(
            processed=len(written),
            indexed=indexed,
            total=len(hashes),
            remaining=max(0, len(hashes) - indexed),
            model_id=embedder.model_id,
        )

    def index_notes(
        self,
        user_id: UserId,
        note_ids: Sequence[UUID],
    ) -> IndexNotesResult:
        """Index explicit notes, used by save-time write-through.

        Only stale documents are embedded, and the response omits global totals
        so a single-note save does not pay an O(notes) status scan.
        """
        embedder = self._require_embedder()
        unique_ids = list(dict.fromkeys(note_ids))[:MAX_INDEX_NOTES]
        with self._index_guard(user_id):
            documents = self._content.get_index_documents(user_id, unique_ids)
            signatures = self._store.signatures(
                user_id,
                embedder.model_id,
                unique_ids,
            )
            stale = [
                doc
                for note_id, doc in documents.items()
                if signatures.get(note_id) != doc.content_hash
            ]
            written = self._embed_and_store(user_id, stale)
            self._prune_once(user_id, embedder.model_id)
        return IndexNotesResult(
            processed=len(written),
            skipped=max(0, len(unique_ids) - len(written)),
            model_id=embedder.model_id,
        )

    def rebuild(self, user_id: UserId) -> RetrievalStatus:
        with self._index_guard(user_id):
            self._store.clear(user_id)
        return self.status(user_id)

    # -- search ------------------------------------------------------------

    def search(
        self,
        user_id: UserId,
        *,
        query: str | None = None,
        note_id: UUID | None = None,
        filter_query: str = "",
        limit: int = 10,
        min_score: float | None = None,
    ) -> SearchResult:
        embedder = self._require_embedder()
        if (query is None) == (note_id is None):
            raise RetrievalError("provide exactly one of query or note_id")
        hashes = self._content.retrieval_hashes(user_id)
        vectors = self._vectors(user_id, embedder.model_id)
        candidate_ids: set[UUID]
        if filter_query.strip():
            candidate_ids = set(
                self._content.search_note_ids(user_id, filter_query)
            )
        else:
            candidate_ids = set(hashes)
        candidate_ids &= set(hashes)
        if note_id is not None:
            candidate_ids.discard(note_id)
            stored = vectors.get(note_id)
            if stored is not None and stored.content_hash == hashes.get(note_id):
                query_vector = _normalize(stored.vector)
            else:
                try:
                    doc = self._content.get_index_document(user_id, note_id)
                except ContentError as exc:
                    raise RetrievalError("the source note was not found") from exc
                query_vector = _normalize(
                    self._embed(
                        embedder,
                        [_document_text(doc)],
                        purpose="query",
                    )[0]
                )
        else:
            assert query is not None
            query_vector = _normalize(
                self._embed(embedder, [query], purpose="query")[0]
            )
        ranked = _rank(query_vector, vectors, candidate_ids)
        if min_score is not None:
            ranked = [row for row in ranked if row[0] >= min_score]
        hits: list[RetrievalHit] = []
        top = ranked[: max(1, min(limit, RETRIEVAL_MAX_LIMIT))]
        documents = self._content.get_index_documents(
            user_id,
            [candidate for _score, candidate in top],
        )
        for score, candidate in top:
            hit_doc = documents.get(candidate)
            if hit_doc is None:
                continue
            hits.append(
                RetrievalHit(
                    note_id=hit_doc.note_id,
                    deck_id=hit_doc.deck_id,
                    note_type_key=hit_doc.note_type_key,
                    fields=dict(hit_doc.fields),
                    tags=hit_doc.tags,
                    score=score,
                )
            )
        indexed = sum(
            1
            for note_id, content_hash in hashes.items()
            if note_id in vectors
            and vectors[note_id].content_hash == content_hash
            and vectors[note_id].model_id == embedder.model_id
        )
        total = len(hashes)
        return SearchResult(
            items=tuple(hits),
            matched=len(ranked),
            indexed=indexed,
            total=total,
            coverage=indexed / total if total else 0.0,
        )

    # -- suggestions -------------------------------------------------------

    def suggest(
        self,
        user_id: UserId,
        *,
        note_type_key: str,
        fields: Mapping[str, str],
        limit: int = MAX_SUGGEST_NEIGHBOURS,
    ) -> SuggestionResult:
        """Suggest tags and a deck from notes similar to an unsaved draft.

        The draft is embedded with the same document shape as the index so
        similarity is comparable. Nothing is written; the answer is a
        score-weighted vote over the nearest neighbours.
        """
        embedder = self._require_embedder()
        hashes = self._content.retrieval_hashes(user_id)
        vectors = self._vectors(user_id, embedder.model_id)
        indexed = sum(
            1
            for note_id, content_hash in hashes.items()
            if note_id in vectors
            and vectors[note_id].content_hash == content_hash
            and vectors[note_id].model_id == embedder.model_id
        )
        total = len(hashes)
        coverage = indexed / total if total else 0.0
        draft_chars = sum(len(value.strip()) for value in fields.values())
        if draft_chars < MIN_DRAFT_CHARS or not vectors:
            return SuggestionResult(
                tags=(), decks=(), indexed=indexed, total=total, coverage=coverage
            )
        draft = _compose_document(note_type_key, fields.items())
        query_vector = _normalize(
            self._embed(embedder, [draft], purpose="query")[0]
        )
        if query_vector.shape[0] != embedder.dimension:
            raise RetrievalError(
                "the local embedding model returned an unexpected "
                f"vector dimension (expected {embedder.dimension})"
            )
        ranked = _rank(query_vector, vectors, set(hashes))
        neighbors: list[Neighbor] = []
        top = ranked[: max(1, min(limit, MAX_SUGGEST_NEIGHBOURS))]
        documents = self._content.get_index_documents(
            user_id,
            [candidate for _score, candidate in top],
        )
        for score, candidate in top:
            neighbour_doc = documents.get(candidate)
            if neighbour_doc is None:
                continue
            neighbors.append(
                Neighbor(
                    score=score,
                    tags=neighbour_doc.tags,
                    deck_id=neighbour_doc.deck_id,
                )
            )
        settings = self._content.get_suggestion_settings(user_id)
        aggregate = aggregate_suggestions(
            neighbors,
            max_tags=settings.max_tags,
            max_decks=settings.max_decks,
            tag_min_similarity=settings.tag_min_similarity,
            deck_min_similarity=settings.deck_min_similarity,
        )
        return SuggestionResult(
            tags=aggregate.tags,
            decks=aggregate.decks,
            indexed=indexed,
            total=total,
            coverage=coverage,
        )

    def _require_embedder(self) -> TextEmbedder:
        if self._embedder is None:
            raise RetrievalUnavailable(
                "No local embedding model is installed. Run "
                "scripts/download_embedding_model.py, then restart the "
                "backend."
            )
        return self._embedder

    def _embed(
        self,
        embedder: TextEmbedder,
        texts: Sequence[str],
        *,
        purpose: Literal["query", "index"],
    ) -> Sequence[Sequence[float]]:
        try:
            return embedder.embed(texts, purpose=purpose)
        except (OSError, RuntimeError, ValueError) as exc:
            raise RetrievalUnavailable(
                "The local embedding model could not be loaded."
            ) from exc
