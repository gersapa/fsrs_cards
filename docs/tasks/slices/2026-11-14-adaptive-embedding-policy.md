---
title: "Adaptive embedding provider policy"
summary: "Measure CPU vs GPU once per hardware fingerprint, use CPU for queries and GPU for indexing when faster, and cache the result."
status: "Delivered"
date: "2026-11-14"
adrs: "0145"
schema: "44"
---

# Adaptive embedding provider policy

## Outcome

ADR 0143's automatic GPU-first rule regressed interactive search on the development
laptop: a 10,000-search simulation against a 1,000-note index took 133 s on CPU versus
about 994 s extrapolated on DirectML, while GPU batch indexing was faster. The new
adaptive policy measures both roles once and routes each to the faster provider.

- `query` embeddings (search, suggestions, related notes) use the measured-fastest
  provider, normally CPU on an iGPU.
- `index` embeddings (batched note indexing) use the measured-fastest provider, normally
  GPU when it wins.
- The first non-empty indexing request calibrates synchronously before its first batch.
  The cache is keyed by a hardware fingerprint covering CPU, RAM, disk hardware IDs, GPU
  adapters/drivers, ONNX Runtime version/providers, model, batch size, policy version,
  and calibration configuration. A RAM/storage/CPU/GPU upgrade or driver update
  re-measures on the next indexing run.
- Defaults before measurement are query=CPU, index=GPU when available. Margins are 15%
  for queries and 10% for indexing, so noise does not flip the policy.
- Calibration is time-boxed (up to 500 samples or 20 s per role), uses synthetic text
  only, and interleaves providers. A failed GPU session selects CPU for both roles in
  memory without caching, so a transient failure retries later.
- `FSRS_EMBEDDING_PROVIDER=auto|cpu|gpu` and `FSRS_EMBEDDING_CALIBRATE=1|0|force`
  control the policy. Logs record calibration medians, chosen providers, cache hits, and
  fallbacks; there is no API, status, or workbench change.

Controlled measurements used by the decision:

| Workload | CPU | DirectML |
|---|---:|---:|
| Single short query | 7.1 ms | 94.3 ms |
| 1,000-note index build, batch 16 | 15.3 ms/note | 10.9 ms/note |
| 10,000 searches, 1,000-note index | 133 s | ~994 s estimated |

The real calibration on this laptop took **40.2 s** and chose **query=CPU,
index=GPU**. Its cached medians (under concurrent machine load) were query CPU 12.1 ms
vs GPU 179.7 ms, and index CPU 51.6 vs GPU 22.2 ms/text. The second indexing call hit the
cache and skipped calibration.

## Verification

- `uv run pytest tests/unit/retrieval/test_policy.py -q`: 17 passed.
- `uv run pytest tests/unit/retrieval tests/integration/retrieval -q`: 61 passed.
- `pnpm ci:backend`: 1,019 passed, 7 skipped in 19m 50s (exit 0).
- `uv run ruff check .`: passed.
- `uv run mypy src`: passed (214 files).
- `scripts/simulate_semantic_searches.py --provider cpu --searches 5 --notes 20`:
  ran successfully after sharing the calibration corpus.
- The real calibration wrote `data/models/embedding-policy.json` with
  `query_provider=cpu`, `index_provider=gpu`, and the expected fingerprint; a second
  index call skipped measurement.
- No schema, migration, OpenAPI, or workbench change.

## Notes

- The policy cache is derived data; deleting `<model-dir>/../embedding-policy.json`
  forces re-measurement.
- Two sessions can coexist when the roles differ (~1 GB of model memory); forcing
  `FSRS_EMBEDDING_PROVIDER=cpu` uses one.
- Battery/AC, thermal throttling, background GPU load, and eGPU changes are not in the
  fingerprint; `FSRS_EMBEDDING_CALIBRATE=force` re-measures.
- `scripts/simulate_semantic_searches.py` is the diagnostic used for the 10,000-search
  comparison and shares the calibration corpus.
