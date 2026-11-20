---
title: "Semantic index auto-maintenance"
summary: "Maintain the semantic index from the workbench while idle, with write-through saves, explicit large builds, a Browser dialog, and a hash-only status read."
status: "Delivered"
date: "2026-11-20"
adrs: "0161"
---

# Semantic index auto-maintenance

## Objective

Stop semantic search from silently omitting stale notes. Keep the derived index current
while the app is open and idle, update a note immediately when it is saved, and make the one
expensive case — a large backlog or a model change — an explicit, visible build. Remove the
duplicated manual index loops from Quick Search and Related Notes and put the remaining
manual surface in Browser.

## Requirement IDs / ADRs

ADR 0161 (client-driven semantic index maintenance). Amends ADR 0061 (retrieval lifecycle
and the compare-and-set wording) and relates to ADR 0061, 0070, 0143, 0145, and 0083.

## In scope

- Hash-only `RetrievalStore.signatures()` reads on the SQLite sidecar and SQL store.
- `POST /v1/retrieval/index-notes`, targeted indexing with a post-embed hash re-check; the
  same re-check in `index_batch`.
- Per-user index lock and `409 retrieval_busy`; prune-once per user/model.
- Workbench `SemanticIndexController`: 60 s idle gate, active-session pause, 20-note auto
  batches with a 5 min/500 note budget, 100-note manual batches with 15 min/2,000 notes,
  write-through debounce, model-change and 1,000-note backlog prompts, per-profile lease,
  one status-bar chip.
- Browser `Semantic Index…` dialog and contextual bar; Remove Quick Search and Related
  Notes index buttons.
- Profile-local `autoIndexEnabled`; remove the old manual batch-size preference.
- Import-result notice when an import leaves a 1,000-note backlog.

## Out of scope

- A server worker or indexing while the app is closed; battery-aware pausing; ANN/vector
  databases; provider embeddings; orphan-vector cleanup; a transfer-busy gate; a true
  database compare-and-set; schema or migration changes. `index_batch` still scans index
  metadata per batch; a cursor-based optimization is deferred.

## Acceptance criteria

- After 60 s idle, the workbench indexes in 20-note batches without a user action; activity
  pauses it and an active review session blocks it; a paused session does not.
- Saving a note updates its vector without waiting for idle.
- A 1,000-note backlog or a changed model shows an explicit build prompt; manual builds
  stop at 15 min/2,000 notes and can continue.
- Browser shows coverage, the model, the estimate, and Build/Stop/Refresh/Rebuild; Quick
  Search and Related Notes only show coverage.
- Status and batch indexing no longer load vector payloads.
- The status chip reports pending, running, paused, blocked, and failed states.

## Verification

- `cd apps/api && uv run pytest tests/unit/retrieval tests/integration/retrieval tests/test_openapi_snapshot.py tests/architecture/test_ownership.py -q`
- `cd apps/api && uv run ruff check . && uv run mypy src`
- `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
- `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
- `cd apps/workbench && pnpm exec playwright test e2e/semantic-index.spec.ts e2e/browse-semantic.spec.ts e2e/quick-search.spec.ts`
- `pnpm docs:generate && pnpm docs:check`
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`

## Evidence

- Retrieval unit/integration, OpenAPI snapshot, ownership, and documentation tests passed.
- `pnpm ci:backend` passed: 1,170 passed, 7 skipped in 14m 46s.
- Ruff and mypy passed.
- Client typecheck passed; 54 client tests passed.
- `pnpm ci:frontend` passed; workbench typecheck and build passed; 1,030 workbench
  tests passed across 125 files.
- Targeted Playwright passed: 7 semantic/Browse tests and 7 Quick Search tests.
- `pnpm docs:check` reports current documentation.
- No schema or migration change; the OpenAPI snapshot and generated client are current.

## Known limit

Automatic maintenance exists only while the workbench is open; closing the app stops it.
In hosted mode the preference is per browser/device, not per account. The backend lock is
process-local, so duplicate work across hosted workers is possible but idempotent. The
indexer still reads the user's index metadata per batch; a cursor-based stale query remains
the next escalation for very large libraries.
