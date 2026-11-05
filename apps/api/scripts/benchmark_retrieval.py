"""Benchmark retrieval ranking at 10k/50k notes without a real library.

Uses the deterministic hashing embedder and an in-memory vector map, so the
numbers measure the ranking loop (normalize + cosine over cached vectors), not
model inference or SQLite I/O. Run it for a size point:

    uv run python scripts/benchmark_retrieval.py --notes 10000 --queries 20
    uv run python scripts/benchmark_retrieval.py --notes 50000 --queries 10

The script prints JSON with index time and search latency percentiles.
"""

from __future__ import annotations

import argparse
import json
import random
import time
from collections.abc import Iterator, Mapping
from typing import Any, cast
from uuid import UUID, uuid4

import numpy as np
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.infrastructure.retrieval.hashing import HashingTextEmbedder
from fsrs_cards_api.modules.content.models import NoteIndexDocument
from fsrs_cards_api.modules.retrieval.models import StoredVector
from fsrs_cards_api.modules.retrieval.service import RetrievalService

WORDS = [f"word{index}" for index in range(5_000)]


class _VectorMap(Mapping[UUID, StoredVector]):
    """A read-only view over a float32 matrix, like a loaded vector store."""

    def __init__(
        self,
        note_ids: list[UUID],
        matrix: np.ndarray,
        hashes: dict[UUID, str],
        model_id: str,
    ) -> None:
        self._ids = note_ids
        self._index = {note_id: row for row, note_id in enumerate(note_ids)}
        self._matrix = matrix
        self._hashes = hashes
        self._model_id = model_id

    def __getitem__(self, note_id: UUID) -> StoredVector:
        return StoredVector(
            note_id=note_id,
            content_hash=self._hashes[note_id],
            vector=cast(Any, self._matrix[self._index[note_id]]),
            model_id=self._model_id,
        )

    def __iter__(self) -> Iterator[UUID]:
        return iter(self._ids)

    def __len__(self) -> int:
        return len(self._ids)


class _Store:
    def __init__(self, vectors: Mapping[UUID, StoredVector]) -> None:
        self._vectors = vectors

    def vectors(
        self,
        user_id: UserId,
        model_id: str,
    ) -> Mapping[UUID, StoredVector]:
        return self._vectors

    def upsert(
        self,
        user_id: UserId,
        vectors: list[StoredVector],
    ) -> None:
        return None

    def clear(self, user_id: UserId) -> None:
        return None

    def count(self, user_id: UserId, model_id: str) -> int:
        return len(self._vectors)


class _Content:
    def __init__(
        self,
        hashes: dict[UUID, str],
        deck_id: UUID,
    ) -> None:
        self._hashes = hashes
        self._deck_id = deck_id

    def note_hashes(self, user_id: UserId) -> dict[UUID, str]:
        return dict(self._hashes)

    def get_index_document(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> NoteIndexDocument:
        return NoteIndexDocument(
            note_id=note_id,
            note_type_key="basic",
            deck_id=self._deck_id,
            fields={"front": f"benchmark {note_id}"},
            tags=(),
            content_hash=self._hashes[note_id],
        )

    def search_note_ids(self, user_id: UserId, query: str) -> list[UUID]:
        return []


def _synthetic_text(rng: random.Random) -> str:
    return " ".join(rng.choice(WORDS) for _ in range(20))


def build(
    notes: int,
    dimension: int,
) -> tuple[RetrievalService, list[str]]:
    rng = random.Random(42)
    embedder = HashingTextEmbedder()
    if embedder.dimension != dimension:
        raise SystemExit(
            f"embedder dimension {embedder.dimension} != {dimension}"
        )
    note_ids = [uuid4() for _ in range(notes)]
    hashes = {note_id: f"hash-{index}" for index, note_id in enumerate(note_ids)}
    matrix = np.zeros((notes, dimension), dtype=np.float32)
    started = time.perf_counter()
    batch = 500
    for start in range(0, notes, batch):
        texts = [_synthetic_text(rng) for _ in range(min(batch, notes - start))]
        rows = np.asarray(embedder.embed(texts), dtype=np.float32)
        matrix[start : start + len(texts)] = rows
    index_seconds = time.perf_counter() - started
    queries = [_synthetic_text(rng) for _ in range(50)]
    vectors = _VectorMap(note_ids, matrix, hashes, embedder.model_id)
    content = _Content(hashes, deck_id=uuid4())
    service = RetrievalService(
        cast(Any, content),
        cast(Any, _Store(vectors)),
        embedder,
        clock=cast(Any, None),
    )
    print(
        json.dumps(
            {
                "event": "indexed",
                "notes": notes,
                "dimension": dimension,
                "seconds": round(index_seconds, 2),
            }
        ),
        flush=True,
    )
    return service, queries


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--notes", type=int, default=10_000)
    parser.add_argument("--queries", type=int, default=20)
    parser.add_argument("--dimension", type=int, default=384)
    parser.add_argument("--limit", type=int, default=10)
    args = parser.parse_args()
    if args.notes < 1 or args.queries < 1:
        parser.error("notes and queries must be positive")

    service, queries = build(args.notes, args.dimension)
    durations: list[float] = []
    user_id = cast(Any, "benchmark-user")
    for query in queries[: args.queries]:
        started = time.perf_counter()
        service.search(user_id, query=query, limit=args.limit)
        durations.append((time.perf_counter() - started) * 1_000)
    ordered = sorted(durations)
    p50 = ordered[len(ordered) // 2]
    p95 = ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))]
    print(
        json.dumps(
            {
                "event": "searched",
                "notes": args.notes,
                "queries": len(durations),
                "limit": args.limit,
                "p50_ms": round(p50, 1),
                "p95_ms": round(p95, 1),
                "max_ms": round(ordered[-1], 1),
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
