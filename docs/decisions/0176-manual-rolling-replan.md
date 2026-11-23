---
title: "0176 — Manual rolling replan from the real review ledger"
summary: "Add an explicit rolling-replan endpoint that builds a ProgressLedger from real review logs, calls the optimizer, and supersedes the advisory plan; no automatic or queue replan."
status: "Accepted"
date: "2026-11-23"
---

# 0176 — Manual rolling replan from the real review ledger

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0174 (read-only adapter), ADR 0175 (advisory plan store and pane),
  ADR 0013 in the optimizer (live submission mode, still open)

## Context

The optimizer's SLICE-10 provides `rolling_replan(snapshot, scenario, ProgressLedger)`.
The ledger carries completed real review IDs, attempts and seconds consumed by study day,
committed new cards, the last real review, and the snapshot fingerprint. The library
subtracts consumed capacity and never replays completed reviews.

The app has the source data: `review_logs` stores every real submission with its study day,
`state_before`, and duration. The advisory plan store records each plan's creation time and
snapshot fingerprint.

## Decision

- Add `POST /v1/exam-plans/{plan_id}/rolling-replan`.
- Build the ledger from real review logs with `review_time >= plan.created_at`:
  completed review IDs, attempts by study day, summed durations, new-card first reviews
  (`state_before = NEW`), and the last review instant.
- Use `MemorySnapshot.fingerprint()` (the library's fingerprint) for
  `current_snapshot_fingerprint`; the app's separate source fingerprint remains provenance
  metadata.
- Run `rolling_replan` with all policies, passing the actual `replan_at` instant, and map
  the `FULLY_OPTIMIZED` result into the existing `ExamPlanOut` shape. Persist a new `exam_plans` row with
  `optimizer = "rolling"` and mark the previous row superseded.
- Expose bounded comparison options on the request (`evaluation_rollouts`,
  `search_rollouts`, seeds); the pane uses small defaults.
- Keep the operation **manual**. No automatic replan after reviews, no plan-aware queue,
  no Study Mode activation, and no live budget authority. Those remain a later ADR; F-01
  (reset/sequence) still blocks real-history fitting and live use.

## Consequences

- A learner can replan from the actual reviews they have completed without changing
  scheduling state.
- The plan row carries the chosen policy result and the full policy comparison under
  `predictions`/`quality`.
- Stale or superseded plans are rejected; the user creates a new plan or replans explicitly.
- The rolling computation can be expensive on large scopes; the API defaults to a small
  Monte Carlo budget and remains synchronous for now.
