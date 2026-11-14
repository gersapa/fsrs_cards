---
title: "0070 — Multilingual local embedding model"
summary: "ADR 0061 shipped an English-only all-MiniLM-L6-v2 ONNX embedder. It cannot rank Spanish or Portuguese notes by meaning, and it handles paraphrased queries…"
status: "Accepted"
date: "2026-11-05"
---

# 0070 — Multilingual local embedding model

- **Status:** Accepted (2026-11-05)
- **Related:** ADR 0061 (local semantic retrieval), ADR 0053 (content hashing),
  `REQ-ASSIST-007`, `NFR-ASSIST-003`.
- **Supersedes:** ADR 0061's English-only model choice only. Its storage,
  lifecycle, API, privacy, and no-schema-change decisions remain in force.

## Context

ADR 0061 shipped an English-only `all-MiniLM-L6-v2` ONNX embedder. It cannot
rank Spanish or Portuguese notes by meaning, and it handles paraphrased queries
poorly even in English. The owner now uses Spanish and mixed-language libraries.
ADR 0061 recorded the intended upgrade path: a multilingual model is a re-index
with a new `model_id`, not a schema change.

## Decision

### Model

- Use `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`: a
  384-dimension, XLM-R-based sentence transformer trained for paraphrase
  similarity across 50+ languages. Masked mean pooling and L2 normalization are
  unchanged from ADR 0061.
- The model is symmetric, so document and query text stay raw; no
  `query:`/`passage:` prefixes and no second document format.
- Persisted identity is `paraphrase-multilingual-MiniLM-L12-v2-onnx-v1`.
  `TextEmbedder` remains the port; the loader selects a token-level hidden state
  and rejects a model whose vocabulary or output width does not match.

### Asset

- Ship the official `sentence-transformers` fp32 ONNX export, downloaded by
  `apps/api/scripts/download_embedding_model.py` into
  `<library-dir>/models/paraphrase-multilingual-MiniLM-L12-v2` (or
  `FSRS_EMBEDDING_MODEL_DIR`). Pin size and SHA-256:
  - `onnx/model.onnx` — 470,301,610 bytes —
    `10f7a088420252b26caf819236ca2c9d2987afd0fc06fec7553b542a5655a05a`
  - `tokenizer.json` — 9,081,518 bytes —
    `2c3387be76557bd40970cec13153b3bbf80407865484b209e655e5e4729076b8`
- The download script fails closed on a size or checksum mismatch. The pins were
  cross-checked against the Hugging Face LFS object ids; a first download remains
  a trust-on-first-use step, mitigated by the official repository and size check.
- The model is not bundled and no note text leaves the device.

### Compatibility and lifecycle

- No schema migration and no OpenAPI change. The index is derived data; every
  row already stores `model_id`.
- After the switch every existing row is stale. `POST /v1/retrieval/index`
  re-embeds bounded batches; after a successful batch the service prunes rows
  from other model ids for that user. `rebuild` still clears every model id.
- There is no fallback to the English model. If the multilingual directory is
  absent or invalid, retrieval reports unavailable with a clear log and UI
  message naming the download script. Loading English weights under the new
  `model_id` would silently corrupt the index.
- The int8 Xenova export (118,308,126-byte graph) is deferred. It is a future
  change with its own `model_id` and a quality comparison; the owner accepted
  the fp32 download and indexing cost in exchange for provenance and fidelity.

## Consequences

- The one-time download grows from ~90 MB to ~470 MB, startup loads the graph in
  a few seconds, and resident memory is materially higher than the English
  MiniLM.
- Spanish, Portuguese, English, and cross-lingual paraphrases rank by meaning.
  Existing English-only installs must download the new model and re-index.
- Test coverage adds ONNX-gated Spanish/Portuguese and cross-lingual checks plus
  an opt-in multilingual golden set (`retrieval_golden_multilingual.json`). The
  default hashing quality gate and all integration contracts are unchanged.
- The legacy `models/all-MiniLM-L6-v2` directory is ignored; it can be deleted.
