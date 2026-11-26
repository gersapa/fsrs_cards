---
title: "Post-Audit Performance Plan"
summary: "Plan for the two remaining decisions: a next-card delta after grading and exact precomputed statistics projections with a reversible migration."
status: "Complete"
date: "2026-11-26"
---

# Post-Audit Performance Plan

- **Date:** 2026-11-26
- **Source:** [Audit Decision Register](2026-11-26-audit-decision-register.md)
- **State:** Complete. D-30, D-31, and D-32 were delivered earlier; this plan covered
  **D-33** and **D-34**, both delivered and verified. The projection follow-up (rule
  version, deleted-history subtraction, rebuild cadence) is in the
  [follow-up plan](2026-11-26-post-audit-followup-plan.md).
- **Rule:** one slice per approval. No commits, tags, or pushes unless the user asks.

## Slice A — D-33 next-card delta

**Goal:** after a session grade, return the next item and updated counts instead of the
entire remaining queue with content.

1. **API.** Add an optional `include=delta` parameter to `POST /v1/reviews` (default
   `full`, so existing callers are unchanged). Add an optional `delta` object to
   `SubmitReviewOut` containing the session header, counts, and the next planned item.
   In delta mode `session` stays null.
2. **Service.** Reuse the already-patched `state_after_review`; serialize only the header,
   counts, and first planned item when delta is requested.
3. **Client.** Session submissions request `include=delta`. `ReviewPanel` patches its local
   queue: remove the graded item, place the returned next item first, update counts and
   session status. If the delta is absent, fall back to the full response.
4. **Edge cases.** Next-card pause, session end, undo, summary counts, optimizer queue
   revision, and an empty remaining queue must keep working.
5. **Contract.** API → `pnpm openapi:export` → `pnpm client:generate` →
   `client:typecheck` / `client:test` → workbench typecheck/test/build → review E2E →
   OpenAPI snapshot test.
6. **Tests.** Backend parity: delta and full responses agree on next item, counts, and
   status for normal, paused, ended, and empty sessions. Client patch test. Review E2E.

## Slice B — D-34 statistics projections

**Goal:** make the exact statistics numbers cheap at scale by maintaining derived
aggregate tables from the append-only review log.

1. **Schema 59 / migration 0061.** Add exact projection tables, for example:
   - daily totals by user, study day, rating, and state-before;
   - hourly totals by user, study day, local hour, rating, and state-before;
   - retention totals by user, study day, state-before, elapsed-day bucket, and rating.
   Backfill from `review_logs` in batches and make the downgrade drop the tables.
   Update `EXPECTED_SCHEMA_VERSION` / `EXPECTED_ALEMBIC_REVISION`, the database doc, and add
   an ADR for the new derived tables.
2. **Maintenance.** Upsert the projections in the same transaction that appends a review
   log; decrement or delete on undo; rebuild the affected user after import/restore or a
   permanent history purge. Use stored `study_day` and `utc_offset_minutes` so a timezone
   change never rewrites history.
3. **Reads.** Statistics reads the projections for daily, calendar, reviews, retention,
   hourly, and answer-button sections; card-derived sections keep their current exact path.
4. **Equivalence.** A test compares projection output with the raw-log path over a seeded
   history that includes normal reviews, again grades, undo, import/restore, and purge.
5. **Performance.** Record first-open and all-time timings before and after on a synthetic
   large library.
6. **Contract.** No API shape change expected; regenerate and verify the snapshot anyway.

## Order and verification

1. Slice A first (smaller, contract-only), then Slice B (schema and data maintenance).
2. Slice A: scoped backend sessions/reviews tests; client/workbench tests; review E2E;
   OpenAPI snapshot.
3. Slice B: migration round-trip; stats equivalence; import/restore and undo tests;
   benchmark before/after; full backend gate.
4. Final: `pnpm ci:backend`, `pnpm ci:frontend`, docs checks, scoped E2E, disposable
   Alembic round-trip, and the Tauri check if any desktop code is touched.

## Risks

- D-33: local queue patching can drift from the server's order/counts. Mitigate with
  parity tests and a full-response fallback.
- D-34: projection maintenance can drift on undo, import/restore, or history purge.
  Mitigate with transactional upserts, rebuild hooks, and an equivalence test.
- Schema 59 changes the public library contract; the migration, backfill, and downgrade
  must round-trip.

## Out of scope

- PostgreSQL gate remains deferred to release.
- The threshold hybrid, SQL aggregation inside the statistics query, and a vector index
  remain future alternatives from D-32/D-34.
