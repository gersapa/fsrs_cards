"""Benchmark local embedding inference by execution provider.

The model asset is ~470 MB and is not committed; download it first with
``scripts/download_embedding_model.py``. Run from ``apps/api``:

    uv run python scripts/benchmark_embedding.py
    uv run python scripts/benchmark_embedding.py --provider cpu
    FSRS_EMBEDDING_PROVIDER=cpu uv run python scripts/benchmark_embedding.py

The output is diagnostic, not part of the verification gate.
"""

from __future__ import annotations

import argparse
import statistics
import time
from pathlib import Path

from fsrs_cards_api.composition import DEFAULT_EMBEDDING_MODEL_DIR
from fsrs_cards_api.infrastructure.retrieval.onnx import (
    OnnxTextEmbedder,
    resolve_provider_preference,
)

SAMPLE_TEXT = "note body about physiology and cardiology mechanisms. " * 40


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--model-dir",
        type=Path,
        default=Path("data") / "models" / DEFAULT_EMBEDDING_MODEL_DIR,
        help="Directory containing model.onnx and tokenizer.json.",
    )
    parser.add_argument(
        "--provider",
        choices=("auto", "cpu"),
        default=None,
        help="Override FSRS_EMBEDDING_PROVIDER for this run.",
    )
    parser.add_argument("--texts", type=int, default=16)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--repeats", type=int, default=3)
    args = parser.parse_args(argv)

    if not (args.model_dir / "model.onnx").is_file():
        print(
            f"embedding model not found at {args.model_dir}; run "
            "scripts/download_embedding_model.py"
        )
        return 1

    preference = resolve_provider_preference(args.provider)
    embedder = OnnxTextEmbedder(
        args.model_dir,
        provider_preference=preference,
    )
    texts = [SAMPLE_TEXT] * max(1, args.texts)
    embedder.embed(texts[:1])  # Warm the session and any GPU shader cache.

    batch_sizes = sorted({1, min(max(1, args.batch), len(texts))})
    for batch_size in batch_sizes:
        samples: list[float] = []
        for _ in range(max(1, args.repeats)):
            started = time.perf_counter()
            embedder.embed(texts[:batch_size])
            elapsed_ms = (time.perf_counter() - started) * 1000
            samples.append(elapsed_ms / batch_size)
        print(
            f"batch={batch_size:2d}: median "
            f"{statistics.median(samples):6.1f} ms/text "
            f"(repeats={len(samples)})"
        )

    print(
        f"preference={preference} active={','.join(embedder.active_providers)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
