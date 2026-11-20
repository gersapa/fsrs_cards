---
title: "0161 — Client-driven semantic index maintenance"
summary: "Maintain the derived semantic index from the workbench while the app is idle, with explicit large builds, write-through for single saves, and no server worker."
status: "Accepted"
date: "2026-11-20"
---

# 0161 — Client-driven semantic index maintenance

- **Status:** Accepted
- **Date:** 2026-11-20
- **Amends:** 0061 (local semantic retrieval; "no background worker and no hidden
  collection sweep", and the compare-and-set wording), 0083 (exclude-from-search
  staleness).
- **Related:** 0070 (model id re-index), 0143/0145 (embedding execution providers), 0158
  (Browser selection patterns), 0160 (delimited-transfer grammar, the preceding ADR).

## Context

Semantic search, Related Notes, Fast Add, and media tag suggestions rank only indexed
notes. Staleness is derived per note from the retrieval hash, but the index is refreshed
only when someone presses **Index now** in Browse, Quick Search, or Related Notes. A stale
index therefore fails silently: results omit notes without an error. The manual actions are
duplicated, have no progress or cancel, and `rebuild` has no UI. ADR 0061 deliberately
avoided a background worker and a hidden collection sweep; that decision remains right for
the server, but it left the client with no maintenance policy.

The desktop backend exits with the app, so a server-side scheduler would add no coverage
for the local app and would index idle hosted users at the operator's cost. Idle, an active
review session, and user-visible messages are workbench concepts. The workbench already
emits content and session events and owns the profile-scoped storage seam.

## Decision

### The workbench owns maintenance

A shell-level semantic index controller runs only while the workbench is mounted, scoped to
the signed-in user and profile. It drives the existing bounded
`POST /v1/retrieval/index` endpoint and a new targeted `POST /v1/retrieval/index-notes`
endpoint. There is no server worker and no indexing while the app is closed.

The controller is visible: a status-bar chip reports pending, running, paused, or failed
work, and a Browser dialog shows coverage, the model, the estimate, and Build, Stop,
Continue, Retry, and Rebuild actions. Manual indexing is consolidated into Browser; Quick
Search and Related Notes keep passive coverage only.

### Gates and budgets

- **Idle:** automatic indexing starts after 60 s without pointer, keyboard, wheel, or focus
  activity and pauses after the current batch when the user returns.
- **Sessions:** an active review session blocks automatic and manual runs; a paused session
  does not.
- **Automatic budget:** 20 notes per batch, about 4 s apart, capped at 5 minutes or 500
  notes per idle window. A budget stop waits for a new active-to-idle cycle.
- **Explicit Build:** a backlog of 1,000 or more stale notes, or a change of `model_id`,
  requires an explicit Build. Manual Build uses 100-note batches and a 15-minute or
  2,000-note window; Continue starts a fresh window.
- **Write-through:** saving one note queues that note for embedding after a 1.5 s debounce,
  coalesced and capped, and flushed in batches of up to 20. Queued ids wait during an
  active session or another run. `note.saved` also fires for priority, deck, and retention
  changes; the hash comparison makes those no-ops.
- **Setting:** `autoIndexEnabled` is a profile-local preference, default on. It gates the
  automatic trickle and write-through; manual Build remains available.
- **Multi-tab:** a profile-scoped lease and a throttled shared `lastActivity` timestamp let
  one tab run and a visible tab take over after the lease expires. The lease is
  best-effort; the backend lock and hash comparison prevent corruption.

### Backend support

- `RetrievalStore.signatures()` returns stored hashes without vector BLOBs, so `status` and
  `index_batch` stop loading the full vector set. Search and suggestions still load vectors
  for ranking.
- `index_notes` accepts up to 200 ids, reads only those documents, compares their hashes,
  and embeds only stale ones. Both index paths re-read the documents after embedding and
  skip notes whose hash changed, so a vector is never written for text that changed while
  it was being embedded.
- Index requests are serialized per user with a process-local lock and return
  `409 retrieval_busy` when another request holds it. This is a duplicate-work guard, not a
  cross-process correctness mechanism; a concurrent last-write-wins upsert is still
  possible and heals on the next status check.
- Rows from another model id are pruned once per service instance per model, not after
  every batch.

### Documentation correction

ADR 0061 described an atomic compare-and-set on `content_hash`; the store has always been
last-write-wins. This ADR replaces that claim with the post-embed re-read above. It also
replaces "no hidden collection sweep" with visible, bounded, cancellable idle maintenance
driven by the workbench.

## Consequences

- Semantic results stop silently losing recently edited or imported notes, and the cost is
  paid during idle time rather than during study.
- The first large build and a model change remain explicit user actions; the UI states the
  estimate and allows Stop/Continue.
- The indexer is unavailable while the app is closed, which is acceptable for a local-first
  desktop app and avoids a server worker.
- The workbench gains timing, lease, and storage keys, but no schema, migration, package, or
  API contract change beyond the new endpoint.
- Hosted deployments keep the same behavior; the setting is per browser there rather than
  per account. A future server-side maintenance job would need its own decision record.
