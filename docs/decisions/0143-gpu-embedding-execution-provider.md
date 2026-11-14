---
title: "0143 — GPU embedding execution provider"
summary: "Semantic retrieval selects a GPU ONNX Runtime provider when available and falls back to CPU; Windows ships the Windows ML runtime."
status: "Accepted"
date: "2026-11-13"
---

# 0143 — GPU embedding execution provider

- **Status:** Accepted (2026-11-13); the automatic GPU-first selection is superseded by
  [ADR 0145](0145-adaptive-embedding-provider-policy.md).
- **Date:** 2026-11-13
- **Related:** ADR 0061 (local semantic retrieval), ADR 0070 (multilingual embedding model),
  ADR 0011 (shared desktop backend), `NFR-ASSIST-003`.

## Context

Local semantic retrieval embeds note text with ONNX Runtime. `OnnxTextEmbedder`
hard-coded `providers=["CPUExecutionProvider"]`, so every query, tag suggestion, and bulk
index ran on the CPU even when a GPU was available. The model is
`paraphrase-multilingual-MiniLM-L12-v2` (384 dimensions, fp32, 470 MB).

Measured on the development laptop (i7-1185G7, Intel Iris Xe, 8 logical cores) with
synthetic 256-token texts and median timings:

| Runtime | 1 query | Bulk (batch 16) | Session load |
|---|---|---|---|
| `onnxruntime` CPU 1.31.1 | 82 ms | 78 ms/text | 1.9 s |
| `onnxruntime-directml` 1.24.4 | 46 ms | 33 ms/text | 3.0 s |
| `onnxruntime-windowsml` 1.30.1 | 48 ms | 34 ms/text | 3.0 s |

Even an integrated GPU gives roughly 1.8× single-query latency and 2.2× bulk throughput.
The win is largest for first-time indexing and rebuilds (about 13 minutes to about 6 for
10,000 notes); interactive search is already debounced.

ONNX Runtime distributions ship the same `onnxruntime` import namespace and cannot coexist
in one environment. The English-only CPU wheel exposes only `CPUExecutionProvider`; the
DirectML/Windows ML wheels expose `DmlExecutionProvider` plus CPU.

## Decision

### Platform-specific runtime

`apps/api/pyproject.toml` selects the distribution with a platform marker:

```toml
"onnxruntime>=1.31.1; sys_platform != 'win32'",
"onnxruntime-windowsml>=1.30.1; sys_platform == 'win32'",
```

- Windows uses `onnxruntime-windowsml` (1.30.1, 26.7 MB wheel), which exposes
  `DmlExecutionProvider` for NVIDIA, AMD, and Intel DX12 GPUs plus
  `CPUExecutionProvider`. It is preferred over `onnxruntime-directml` (last release
  1.24.4) because it is current.
- Linux, macOS, and the hosted image keep the plain CPU wheel. The frozen Windows desktop
  backend therefore ships a GPU-capable runtime; other deployments do not.
- `onnxruntime-gpu` (CUDA, 158 MB wheel plus the CUDA/cuDNN runtime) is out of scope.
  It remains a possible opt-in extra for a GPU server, not a desktop installer payload.

### Selection and fallback

- `FSRS_EMBEDDING_PROVIDER` is `auto` (default) or `cpu`. `auto` prefers
  `CUDAExecutionProvider` when a CUDA runtime was installed manually, then
  `DmlExecutionProvider`, then `CPUExecutionProvider`. The list always ends with CPU so
  ONNX Runtime can fall back per node. Unknown values log a warning and behave as `auto`.
- Session creation retries once with CPU when the GPU session cannot start (old driver,
  unavailable adapter, insufficient GPU memory). If a running GPU session raises during
  inference, the batch is retried once on a CPU session and the process stays on CPU.
- One INFO log line records the requested and active providers.
- `model_id`, dimension, batching, pooling, and normalization are unchanged. CPU and GPU
  vectors differ only by floating-point kernel ordering (~1e-6), so no re-index, schema,
  API, or OpenAPI change is needed.

### Verification

- Provider selection and both fallback paths are unit-tested without a model; the
  ONNX-gated quality tests and E2E stay on CPU (E2E already uses the deterministic hashing
  embedder under `APP_ENV=test`). GPU presence never changes test worker counts.
- `scripts/benchmark_embedding.py` reports the active provider and median ms/text on any
  machine.
- The desktop PyInstaller build asserts that `DirectML.dll` is present, and the desktop
  smoke now runs one real search so the frozen runtime is exercised, not just reported
  available. The frozen backend grows from about 123 MB to 151 MB on disk (the ONNX Runtime
  payload is 70 MB, including `DirectML.dll`); the NSIS installer grows from 44.59 MiB to
  54.12 MiB (+9.5 MiB) after compression.

## Consequences

- Installations on machines without a usable GPU fall back automatically; a `cpu` override
  remains for support. Startup stays cheap because the session is still lazy; the first
  semantic request pays the load.
- The Windows runtime is 1.30.1 while the CPU runtime is 1.31.x. Only stable inference
  APIs are used, and the difference is recorded here.
- The Windows ML wheel prints a benign "Init provider bridge failed" runtime warning on
  import; DirectML still initializes and is used.
- GPU memory holds the 470 MB graph while the session is alive. Low-memory adapters fall
  back on session creation or inference.
- No text leaves the device; this is the same local model, only a different execution
  provider.
- CUDA acceleration is not packaged. A future ADR may add an opt-in extra for GPU servers.
