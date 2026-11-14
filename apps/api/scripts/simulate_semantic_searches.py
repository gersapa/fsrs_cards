"""Simulate semantic searches over a synthetic note index by execution provider.

Each simulated search embeds one short query and ranks the synthetic index with
the same ``_rank`` function the retrieval service uses. The index is built once
per run with the real model and the same provider.

    uv run python scripts/simulate_semantic_searches.py --provider auto
    uv run python scripts/simulate_semantic_searches.py --provider cpu

The default run performs 10,000 searches against 1,000 notes. This is a
diagnostic, not part of the gate.
"""

from __future__ import annotations

import argparse
import json
import statistics
import time
from pathlib import Path
from uuid import uuid4

import numpy as np

from fsrs_cards_api.composition import DEFAULT_EMBEDDING_MODEL_DIR
from fsrs_cards_api.infrastructure.retrieval.calibration import (
    note_corpus,
    query_corpus,
)
from fsrs_cards_api.infrastructure.retrieval.onnx import OnnxTextEmbedder
from fsrs_cards_api.modules.retrieval.models import StoredVector
from fsrs_cards_api.modules.retrieval.service import _rank


def percentile(samples: list[float], fraction: float) -> float:
    ordered = sorted(samples)
    index = min(len(ordered) - 1, max(0, int(len(ordered) * fraction) - 1))
    return ordered[index]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--model-dir",
        type=Path,
        default=Path("data") / "models" / DEFAULT_EMBEDDING_MODEL_DIR,
    )
    parser.add_argument(
        "--provider",
        choices=("auto", "cpu"),
        default="auto",
    )
    parser.add_argument("--searches", type=int, default=10_000)
    parser.add_argument("--notes", type=int, default=1_000)
    parser.add_argument("--top", type=int, default=10)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args(argv)

    if not (args.model_dir / "model.onnx").is_file():
        print(f"embedding model not found at {args.model_dir}")
        return 1

    notes = note_corpus(args.notes, seed=args.seed)
    queries = query_corpus(args.searches, seed=args.seed)

    embedder = OnnxTextEmbedder(
        args.model_dir,
        provider_preference=args.provider,
    )
    embedder.embed([queries[0]])  # Warm the session and shader cache.

    started = time.perf_counter()
    note_vectors = embedder.embed(notes)
    index_seconds = time.perf_counter() - started
    note_ids = [uuid4() for _ in notes]
    stored = {
        note_id: StoredVector(
            note_id=note_id,
            content_hash="synthetic",
            vector=np.asarray(vector, dtype=np.float32),
            model_id=embedder.model_id,
        )
        for note_id, vector in zip(note_ids, note_vectors, strict=True)
    }
    candidates = set(note_ids)

    # One untimed search so allocator and cache state are comparable.
    _rank(np.asarray(embedder.embed([queries[0]])[0]), stored, candidates)

    latencies: list[float] = []
    started = time.perf_counter()
    for query in queries:
        query_started = time.perf_counter()
        vector = embedder.embed([query])[0]
        _rank(np.asarray(vector), stored, candidates)[: args.top]
        latencies.append((time.perf_counter() - query_started) * 1000)
    total_seconds = time.perf_counter() - started

    result = {
        "provider": args.provider,
        "active_providers": list(embedder.active_providers),
        "searches": len(queries),
        "notes": len(notes),
        "index_build_seconds": round(index_seconds, 3),
        "index_build_ms_per_note": round(index_seconds * 1000 / len(notes), 3),
        "total_seconds": round(total_seconds, 3),
        "searches_per_second": round(len(queries) / total_seconds, 3),
        "mean_ms": round(statistics.fmean(latencies), 3),
        "median_ms": round(statistics.median(latencies), 3),
        "p95_ms": round(percentile(latencies, 0.95), 3),
        "p99_ms": round(percentile(latencies, 0.99), 3),
        "min_ms": round(min(latencies), 3),
        "max_ms": round(max(latencies), 3),
    }
    print(json.dumps(result))
    if args.output is not None:
        args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
