---
title: "0195 — Reactive optimizer replanning in an active session"
summary: "Refresh an Exam optimized session's queue in place from a fresh plan built off the session's budget anchor, with opt-in attempt and age triggers and no budget reset."
status: "Accepted"
date: "2026-11-24"
---

# 0195 — Reactive optimizer replanning in an active session

- **Status:** Accepted
- **Date:** 2026-11-24
- **Related:** ADR 0175 (plan store), 0176 (manual rolling replan), 0177 (staleness),
  0178 (advisory mode), 0179 (explicit optimizer session), 0181 (cadence and rollover),
  0186 (mid-review rollover), and optimizer ADR-0013/0014.

## Context

Optimizer ADR-0014 chooses a hybrid cadence: a cheap next-card decision after each rating,
plus a full rolling replan at study-day start, on request, after a material change, or after a
bounded number of attempts. The app implemented the start/request paths only.

Every submitted review changes card state, so the persisted plan's source fingerprint is stale
immediately. The session keeps serving its original queue, and a new **Exam optimized** session
falls back to the normal queue unless the learner replans manually. This leaves long sessions
on an old order and makes the stale fallback a common dead end.

While designing the live path we found that a rolling-replan chain does **not** carry remaining
capacity in the current code. `ExamPlanService.rolling_replan` rebuilds the scenario from the
stored request, whose daily cap is still the original cap, while the progress ledger counts
only reviews since the previous plan. Chaining from the latest queue plan would compute
`cap − usage_since_last_plan`, over-allocating the day.

## Decision

**Adopt a fresh plan in place, built from the session's immutable budget anchor.**

- `settings_json["optimizer"]` keeps two identities:
  - an immutable **budget anchor** (`plan_id`, `plan_created_at`, `study_day`, `attempt_cap`,
    `attempts_used`), which remains the only budget enforcement input; and
  - a mutable **queue plan** (`queue_plan_id`, `queue_plan_created_at`,
    `queue_snapshot_fingerprint`, `queue_revision`, `queue_plan_attempts_base`).
- Every live plan is computed from the anchor (`since=anchor.created_at`,
  `existing_plan_id=anchor.plan_id`, request rebuilt from `anchor.request`) so the returned day
  cap is the true remaining budget. The saved row supersedes the current chain tip with a
  compare-and-set; a lost race returns a typed no-op.
- New endpoint `POST /v1/sessions/{session_id}/optimizer-replan`. The active session's pending
  items are reconciled in one locked transaction: reviewed rows are immutable, skipped rows are
  never resurrected, dropped planned rows are deleted, new cards are inserted, and ordinals are
  renumbered in two phases. The first planned card is protected so the card on screen is never
  dropped. Reviewed cards and the cumulative attempt count are preserved.
- Expected failures are a 200 `unchanged` outcome with a typed reason
  (`budget_exhausted`, `day_changed`, `plan_not_actionable`, `no_plan_today`,
  `today_complete`, `plan_superseded`, `session_changed`, `compute_failed`) and leave the
  queue untouched. Unknown/non-optimizer/inactive sessions keep the existing error mapping.
- **Cadence and controls.** A profile-local Settings → Study preference (default **off**,
  interval **10**, clamped 1–50) turns the refresh on. The trigger is server-derived:
  `attempts_since_replan` reaches the interval, or the queue plan is older than 20 minutes and
  at least one attempt has been made. A disabled, inactive, exhausted, or in-flight session
  never triggers. A 20-second client timeout keeps the current queue usable while a refresh is
  computed.
- **Compute.** Synchronous with `evaluation_rollouts=10`, `search_rollouts=1`, and only the
  stored policy (`FULLY_OPTIMIZED` when the plan has none). There is no worker or server push.
- **Hosted correctness.** The review commit hook now takes the session row `FOR UPDATE` for
  optimizer sessions before writing the budget mirror, so adoption and review serialization
  cannot lose the queue metadata. SQLite already serializes writers. A Postgres deadlock is
  aborted rather than retried; the refresh fails harmlessly and the next interval tries again.

## Consequences

- A long **Exam optimized** session follows a fresh plan every N attempts or 20 minutes without
  changing the session id, the original cap, or the cumulative used count. The header continues
  to show the same budget window.
- Any review still makes the persisted plan stale; the new queue plan is stale again after the
  next review. This is expected and is why the cadence is attempt-driven rather than
  staleness-driven.
- **Amends** ADR 0176/0177's "manual only, no automatic replan", ADR 0179's "replanning starts
  a new budget window", and ADR 0181's "does not silently replan while reviewing". The refresh
  is opt-in, foreground, review-driven, and keeps the same window. ADR 0175's exception remains
  limited to explicit optimizer sessions.
- ADR 0186's budget-exhausted rule still holds; it is now structural because the anchor cannot
  be reset by replanning.
- Each successful refresh appends one immutable `exam_plans` row. Pruning is deferred.
- Closing the workbench stops live replanning; there is no background worker.
- The pre-existing manual chained-replan cap over-allocation is documented but not fixed by
  this slice; the live path avoids it by building from the anchor.
- No migration: only keys inside existing JSON columns, code-only repository methods, and one
  new endpoint.
