---
title: "0145 — Adaptive embedding provider policy"
summary: "Measure CPU vs GPU once per hardware fingerprint, use CPU for queries and GPU for indexing when faster, and cache the result."
status: "Accepted"
date: "2026-11-14"
---

# 0145 — Adaptive embedding provider policy

- **Status:** Accepted
- **Date:** 2026-11-14
- **Related:** ADR 0061 (local semantic retrieval), ADR 0070 (multilingual embedding
  model), ADR 0143 (GPU execution provider; its automatic GPU-first rule is superseded
  here).

## Context

ADR 0143 made `auto` prefer the GPU for every embedding call. A 10,000-search
simulation against a 1,000-note index on the development laptop (i7-1185G7, Intel Iris
Xe, Windows 11) showed that this regresses interactive search:

| Workload | CPU | DirectML |
|---|---:|---:|
| Single short query (5–20 words) | **7.1 ms** | 94.3 ms |
| 1,000-note index build, batch 16 | 15.3 ms/note | **10.9 ms/note** |
| 256-token texts, batch 16 | 78 ms/text | **35 ms/text** |
| 10,000 searches, 1,000-note index | **133 s** | ~994 s (extrapolated) |

The crossover is batching, not the device: DirectML has a large per-call overhead, so
one short query is about 13× slower on the GPU, while batched indexing is faster. CPU
is ~7.5× faster for the full search simulation. The fastest provider is also
machine-specific and can change with a GPU driver or hardware upgrade.

## Decision

### Two roles, one policy

- Every embedding call declares a purpose: `query` for one-off search, suggestion, and
  related-note embeddings; `index` for batched note indexing.
- Defaults before measurement: `query = CPU`, `index = GPU` when the installed runtime
  exposes a GPU provider, otherwise CPU. This keeps searches fast from the first call.
- Measure both roles on the first indexing request (blocking, before its first batch)
  and choose per role. "Always GPU for indexing" is not assumed: a weak GPU or very
  short notes can make CPU indexing faster.

### Calibration

- Deterministic synthetic corpus only; no library text is read.
- Warm up both sessions, then measure both providers interleaved: one short query per
  call for the query role, batches of 16 note-like texts for the index role.
- Time-boxed: up to 500 samples or 20 s per role (whichever comes first), medians only.
- Margins avoid noise-driven flips: GPU query only when at least 15% faster; GPU index
  only when at least 10% faster; otherwise CPU.
- No GPU provider exposed → CPU/CPU, cached. A GPU that is exposed but fails to create
  a session or degrades during measurement → CPU/CPU in memory, not cached, so a
  transient driver failure retries next run.
- Insufficient samples → keep defaults and do not cache.
- Measured on the development laptop: calibration takes about 40 s and chooses
  query=CPU, index=GPU.

### Hardware fingerprint and cache

- The result is cached in `<model-dir>/../embedding-policy.json` (the machine-level
  `<appData>/models/` directory on the desktop), versioned and written atomically. It is
  derived data: deleting it forces re-measurement.
- The fingerprint covers platform/OS, CPU name, total RAM, disk hardware IDs (removable
  `USBSTOR` entries excluded), GPU adapter names and driver versions, ONNX Runtime
  version and providers, `model_id`, batch size, policy version, and calibration
  configuration. A RAM, storage, CPU, or GPU upgrade, or a driver update, changes it and
  triggers a re-measure on the next indexing request, as requested.
- A corrupt or older cache is replaced; a newer cache version is refused and never
  overwritten, and the backend uses safe defaults for that process.
- The cache is read on first use so a measured policy applies immediately; fingerprint
  verification and calibration happen on the first indexing call. An empty library never
  calibrates.

### Routing and fallback

- The adaptive embedder keeps one lazy session per chosen provider. When the roles
  differ, the CPU query session and GPU index session have separate locks, so a long
  indexing batch no longer blocks interactive queries. When the roles match, one session
  is used.
- Session creation or inference failure falls back to CPU for that role, logs a warning,
  and updates only the in-process policy; the calibrated cache is left intact.
- `model_id`, dimension, pooling, normalization, and batch size are unchanged; CPU and
  GPU vectors remain interchangeable and no re-index or schema change is needed.

### Configuration and visibility

- `FSRS_EMBEDDING_PROVIDER=auto` (default, adaptive), `cpu` (force CPU for both roles),
  or `gpu` (force GPU for both roles, CPU fallback).
- `FSRS_EMBEDDING_CALIBRATE=1` (default), `0` (use the cache or defaults without
  measuring), or `force` (ignore a matching cache and re-measure).
- INFO logs record calibration start/end, medians, chosen providers, fingerprint
  changes, cache hits, and fallbacks. No API, status, or workbench change.

## Consequences

- The first indexing run after an install or hardware/driver change pauses about
  40 s once; later runs hit the cache. `FSRS_EMBEDDING_CALIBRATE=0` opts out.
- Two sessions can coexist (~1 GB of model memory) when queries use CPU and indexing
  uses GPU. Constrained machines can force `cpu`.
- Measurements happen under the current machine state; battery/AC, thermal throttling,
  background GPU load, and eGPU changes are not part of the fingerprint. The index role
  varied between about 22 and 67 ms/text across loaded runs on the development laptop,
  so a noisy run can flip a close decision; the `force` setting re-measures.
- Hosted/Linux uses the CPU runtime and skips calibration. Tests and E2E pin CPU or use
  the deterministic hashing embedder.
- No OpenAPI, schema, migration, or vector-identity change.
