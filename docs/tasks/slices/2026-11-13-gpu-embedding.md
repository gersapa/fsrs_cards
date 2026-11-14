---
title: "GPU embedding execution provider"
summary: "Semantic retrieval prefers a GPU ONNX provider and falls back to CPU; the Windows desktop backend ships the Windows ML runtime."
status: "Delivered"
date: "2026-11-13"
adrs: "0143"
schema: "43"
---

# GPU embedding execution provider

## Outcome

Local semantic retrieval no longer hard-codes `CPUExecutionProvider`. The embedder resolves
`FSRS_EMBEDDING_PROVIDER` (`auto` by default, `cpu` override), prefers CUDA and then
DirectML when the installed ONNX Runtime exposes them, and always keeps
`CPUExecutionProvider` last. Session creation retries once on CPU when the GPU path fails;
a failed GPU inference retries the batch on a fresh CPU session and stays there for the
process lifetime. The requested and active providers are logged.

Windows packages `onnxruntime-windowsml` (1.30.1) instead of the CPU wheel; Linux, macOS,
and the hosted image keep `onnxruntime` (1.31.1). The model, `model_id`, vector dimension,
batching, pooling, and normalization are unchanged, so no re-index, migration, or API
contract change was needed.

Benchmark on the development laptop (i7-1185G7, Intel Iris Xe, 8 logical cores), using
`scripts/benchmark_embedding.py` with synthetic 256-token texts:

| Provider | 1 text | Batch 16 |
|---|---:|---:|
| `DmlExecutionProvider` (auto) | 41.5 ms | 35.2 ms/text |
| `CPUExecutionProvider` | 86.7 ms | 77.6 ms/text |

That is about 2.1× single-query and 2.2× bulk throughput. The biggest practical gain is
first-time indexing and rebuilds; interactive search is already debounced.

## Verification

- `uv run pytest tests/unit/retrieval tests/integration/retrieval -q`: 44 passed.
- `uv run pytest tests/unit -q`: all 382 unit tests passed (exit 0).
- `pnpm ci:backend`: 1,003 passed, 7 skipped in 15m 19s (exit 0), including the
  concurrently delivered review-log slices in the same tree.
- `uv run ruff check .`: passed.
- `uv run mypy src`: passed.
- `uv run python scripts/benchmark_embedding.py`: active
  `DmlExecutionProvider,CPUExecutionProvider`; `--provider cpu` active
  `CPUExecutionProvider`.
- `pnpm desktop:backend:build`: passed; `DirectML.dll` is present in
  `_internal/onnxruntime/capi/`. The frozen tree is 151 MB / 1,160 files (about 28 MB more
  than the CPU build; the ONNX Runtime payload is 70 MB).
- `pnpm desktop:smoke` (schema 44 after the concurrent review-log migration): passed,
  including the new real `/v1/retrieval/search` call against the bundled 470 MB model.
  Re-running the same smoke with `FSRS_EMBEDDING_PROVIDER=cpu` also passed, exercising the
  packaged CPU fallback.
- `pnpm desktop:bundle`: 54.12 MiB installer (56,746,175 bytes), up from 44.59 MiB
  (46,760,681 bytes), a +9.5 MiB increase after NSIS compression.
- No schema, migration, or OpenAPI change.

## Notes

- The Windows ML wheel prints a benign "Init provider bridge failed" runtime warning on
  import; DirectML still initializes and is used.
- Tests and E2E remain CPU-bound: the ONNX quality tests pass
  `provider_preference="cpu"` and E2E uses the deterministic hashing embedder under
  `APP_ENV=test`.
- CUDA packaging (`onnxruntime-gpu` plus the CUDA/cuDNN runtime) remains out of scope.
