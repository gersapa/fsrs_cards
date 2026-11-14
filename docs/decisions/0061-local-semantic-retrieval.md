---
title: "0061 — Local semantic retrieval"
summary: "The learner wants to ask \"find what in my collection is closest to this concept\" and get ranked notes, not only exact-term matches. The browser already has one…"
status: "Accepted"
date: "2026-11-04"
---

# 0061 — Local semantic retrieval

- **Status:** Accepted (2026-11-04); implementation follows slice A3. The
  English-only model choice is superseded in part by
  [ADR 0070](0070-multilingual-embedding-model.md); the "sees every note field" statement
  is amended by [ADR 0083](0083-exclude-from-search-semantic.md) (fields marked exclude
  from search are no longer embedded). The storage, lifecycle, API, privacy, and
  no-schema-change decisions remain in force.
- **Related:** ADR 0036 (browser search grammar), ADR 0053 (content hashing), ADR 0059
  (assistant broker), `REQ-ASSIST-007`, `NFR-ASSIST-003`.
- **Schema:** hosted table only; the desktop index is a derived sidecar.

## Context

The learner wants to ask "find what in my collection is closest to this concept" and get
ranked notes, not only exact-term matches. The browser already has one search grammar
(bare terms, `deck:`, `note:`, `tag:`, `field:`, `is:`, dates, negation, `or`, parentheses,
wildcards) and filters all of a user's rows in Python. There is no database FTS index, no
vector extension, no `LargeBinary` column, and no background worker.

Semantic indexing sees every note field. Sending that text to a provider for embedding
would create a silent egress path that contradicts the local-first design. The index is
also large enough that putting it in the portable library file would multiply every backup.

The owner chose an English-only local model for v1, with a later multilingual upgrade.

## Decision

### Filter first, rank second

Structured filters continue to use the existing search grammar and content service. The
retrieval service resolves the candidate note set first, then embeds the query (or uses the
source note's vector) and ranks candidates by cosine similarity. It may fuse the existing
lexical match with the vector score for ordering and reports `matched_by`. There is no
second search grammar and no separate filter implementation.

### Local English-only model

- A `TextEmbedder` port wraps a small English sentence-transformer exported to int8 ONNX
  (384 dimensions, roughly 25 MB). Provider embeddings stay an optional later mode with
  their own consent and cost; they are never the default.
- The model is downloaded on first use from a pinned URL and verified by SHA-256 rather
  than bundled. The Settings surface shows the download and its size; the feature stays
  off until the model is present. A fully offline installer may bundle the same artifact
  later without changing the contract.
- Every vector stores a `model_id`. A multilingual model is a later re-index, not a schema
  change. Portuguese notes are not semantically matched well by the English model; exact
  terms, tags, fields, and the existing lexical search still work, and the UI documents
  the limitation.
- A packaging spike precedes schema or UI work. It proves ONNX runtime, model loading,
  indexing speed, and PyInstaller packaging in the frozen desktop backend. If it fails, the
  fallbacks in order are: bundle the model, use provider embeddings behind consent, or ship
  lexical-only related search.

### Storage

- **Desktop/SQLite:** a derived sidecar next to the library (for example
  `<library>.assistant-index.sqlite`) with `note_id`, `content_hash`, `model_id`, `vector`,
  and metadata. It is a rebuildable cache, not canonical data; the portable library file
  remains the single source of truth and the backup unit. Deleting the sidecar loses
  nothing.
- **Hosted/PostgreSQL:** a user-scoped `retrieval_documents` table using a portable
  `LargeBinary` vector payload (SQLite BLOB / PostgreSQL `bytea`). `pgvector`, `sqlite-vec`,
  and a database FTS index are later optimizations with their own ADR; v1 ranks in Python.
- Every row and query is `user_id`-scoped.

### Index lifecycle

- On note save, the note's new `content_hash` makes its stored vector stale. On delete, the
  vector is removed. On import, imported notes are stale until indexed.
- `POST /v1/retrieval/index` processes a bounded batch (initially 100 notes) and reports
  progress. The workbench loops with a visible progress bar and a Cancel action. There is no
  background worker and no hidden collection sweep.
- `GET /v1/retrieval/status` reports total/indexed/stale counts, model id, coverage, and the
  last error. Search results carry a coverage note while the index is partial.
- Embedding never runs inside a write transaction. One short UnitOfWork reads the dirty
  note and hash, the transaction closes, the embedder runs, and a second short UnitOfWork
  upserts with a compare-and-set on `content_hash`. This respects SQLite's
  `BEGIN IMMEDIATE` serialization.
- Rebuild clears the user's derived rows and runs the batch again; it never touches notes.

### API and module

New `modules/retrieval/` and `infrastructure/retrieval/`, wired in `composition.py`,
`app_factory.py`, and `migrations/env.py` for the hosted table.

```text
POST /v1/retrieval/search    query or source note, filters, limit
GET  /v1/retrieval/status    coverage, model, stale count
POST /v1/retrieval/index     process one bounded batch
POST /v1/retrieval/rebuild   clear the derived index
```

## Consequences

- New runtime dependencies and a model asset; the PyInstaller spec and desktop smoke test
  must prove the frozen backend loads it. The installer stays small because the model is
  downloaded.
- The index can be deleted and rebuilt at any time; it is not backed up and not part of the
  portable library. A restore makes the index stale until a rebuild.
- English-only v1 is a documented quality limit. Multilingual support is a re-index with a
  new `model_id`.
- Brute-force cosine is acceptable for roughly 10k–50k notes with an in-process cache. Above
  that, evaluate `sqlite-vec` or `pgvector` behind the same port with a new ADR. Do not add
  an external vector service.
- No note text leaves the device for indexing. Search results sent to a provider are covered
  by the read consent and receipt rules of ADR 0042/0059.
- Tests cover embedder determinism, vector scoping and staleness, a small golden ranking
  set, model-id re-index, bounded indexing, packaging, and a stubbed-embedder E2E.
