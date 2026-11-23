---
title: "0095 — Mercy capacity rebalancing"
summary: "Unified Reschedule (ADR 0093) deferred mercy: a per-card relative delay based on each card's own due day. The clarified concept is larger. A user can be…"
status: "Accepted"
date: "2026-11-06"
---

# 0095 — Mercy capacity rebalancing

- **Status:** Accepted
- **Date:** 2026-11-06
- **Amended by:** ADR 0172 (exam planning retired)
- **Amends:** ADR 0018 (daily-limit accounting), ADR 0091 (Pos semantics), ADR 0093
  (the deferred mercy note)
- **Related:** ADR 0012 (priority), ADR 0013 (retention scopes), ADR 0019 (plan
  staleness), ADR 0045 (sessions), ADR 0056 (study mode)

## Context

Unified Reschedule (ADR 0093) deferred **mercy**: a per-card relative delay based on each
card's own due day. The clarified concept is larger. A user can be overwhelmed when the
due load over the next stretch of days exceeds the number of repetitions they can actually
do, and their capacity is not flat: weekdays differ, and specific dates (for example exam
days) are much tighter. The question is how to redistribute due days across a short horizon
so that the least weighted expected forgetting occurs — not how to move one card.

The existing machinery does not answer it:

- **Per-preset review allowances** (ADR 0018) cap one preset's review-state claims for one
  study day. They are execution limits, not a multi-day plan, and they do not see learning,
  new cards, or the coming days.
- **Anki-style "maximum reviews/day"** simply refuses claims; the overflow stays due and is
  reviewed whenever capacity appears. The placement is then decided by queue order and is
  unbounded in time.
- **Unified Reschedule** (ADR 0093) is manual, per card, and has no cost model.
- **exam_revision planning** shapes reviews toward a fixed deadline and writes planning
  tables, not `cards.due`. It owns the load while a plan is active and is deliberately
  exclusive with mercy.

Mercy therefore needs its own decision: a capacity profile, a cost model, a batch
redistribution, a preview/apply/undo path, and an optional automatic mode. This ADR records
the design; it does not change exam planning or the unified Reschedule action.

## Decision

### 1. Capacity model

- Capacity is **repetitions per study day**, per user. It has three layers, highest
  precedence first:
  1. **Date overrides** — specific ISO study days, for example an exam day with a much
     smaller number;
  2. **Weekday pattern** — seven values, Monday through Sunday;
  3. **Fixed default** — one value used when neither of the above matches.
- The profile is stored per user and edited in the **Mercy window**. It is one source of
  truth: the on-demand window and automatic mode read the same saved profile.
- The horizon defaults to 10 study days (allowed 1–30). The spillover window defaults to
  14 study days (allowed 0–30).
- Capacity is the user-level ceiling for **normal** repetitions. It is enforced while the
  session is built and while slots are claimed, not only displayed:
  - learning/relearning steps are counted first and are never blocked (their current
    bypass remains);
  - due reviews receive the remaining capacity, capped by the preset's
    `reviews_per_day`;
  - new cards receive only what remains, capped by the preset's `new_per_day`. New cards
    never displace a due review.
  - ahead/filtered reviews bypass capacity exactly as they bypass normal allowances.
- Mercy's demand profile is **learning/relearning due plus movable review-state cards**.
  New cards are outside the move set and merely consume leftover capacity; they are never
  postponed by mercy. Fixed load that alone exceeds capacity is reported, not moved.
- Only capacity is new here. Desired retention, priority, and review submission remain
  owned by their existing paths.

### 2. Cost model

For each movable card `i` and candidate study day `d`:

```text
cost(i, d) = priority_i × [ shortfall_i(d) + λ × earliness_i(d) ]

shortfall_i(d) = max(0, desired_i − R_i(d))
earliness_i(d) = max(0, R_i(d) − desired_i)
```

- `R_i(d)` is FSRS retrievability from `fsrs_core` through the existing adapter. No FSRS
  math is implemented in this repository.
- `desired_i` is the existing effective desired-retention scalar: card override, then deck,
  then preset, then user settings.
- `priority_i` is the card priority 1–5. It is a **weight**, not a hard protection; a
  priority-5 card costs five times more to move than a priority-1 card. There is no
  "never move" class.
- `λ = 0.2` is a documented constant, not a setting. It makes an early review a real but
  second-order cost, so advancing happens only when it relieves a later overload.
- The baseline day `b_i` is `max(today, card.due day)`. It sets eligibility and direction;
  an overdue card's baseline is today. The cost itself is absolute, so moving a card toward
  its desired retention lowers cost, and moving past it pays earliness.
- Excluded from movement: new, learning/relearning, suspended, buried, and soft-deleted
  cards.
- **Acknowledged approximation.** The model uses retention at the scheduled review, not
  the long-run workload effect of the shifted next interval. It is accurate enough to rank
  cards against each other, which is what the optimizer needs. Long-run workload modeling
  is deferred.

### 3. Optimizer

The planning window is `[today, today + horizon + spillover]`.

1. Build the per-day profile: demand is learning/relearning due plus movable review cards;
   capacity comes from the three-layer profile (spillover days use the same profile).
2. Compute `E = Σ max(0, demand[d] − capacity[d])` over the horizon.
3. **Postpone pass.** While a day is over capacity, move the card with the smallest
   marginal cost increase to the nearest day with slack; recompute and repeat. This is
   water-filling over separable convex costs with linear capacities, deterministic by
   `(marginal cost, due day, card id)`. Exact min-cost flow is an option if tests show the
   greedy pass is materially off; it is not the v1 requirement.
4. **Advance pass.** Only if a later day is still over capacity after pass 3 and an earlier
   day has slack: move the cheapest eligible cards earlier. Never advance merely to fill
   idle capacity. An advance is at most `min(7 days, 25% of the card's current interval)`
   and never before today.
5. **Spillover.** Extend the window one day at a time up to `spillover_days`; every
   extended day is also capped at its capacity. If demand still exceeds capacity, stop and
   report the residual as **remains overdue** — the plan does not silently extend forever
   or pretend the deficit is solved.
6. **Delay bound.** A move is bounded by the end of the spillover window; there is no
   separate per-card delay cap.

The plan reports per-day before/after, cards moved, weighted cost before/after, `E`, and
the residual. The weighted-cost improvement is the same number the automatic threshold
uses.

### 4. Preview, apply, and undo

- `POST /v1/mercy/preview` computes a plan without writing. It returns the day profile,
  the moves, the cost summary, and a preview token carrying the expected `old_due` per
  card.
- `POST /v1/mercy/apply` revalidates the snapshot in one UnitOfWork: cards whose due day
  changed since the preview are skipped and reported; unchanged cards move. Apply is
  idempotent by an apply key, so a retry cannot double-move.
- A move changes **only `cards.due`**. It appends one `card_schedule_changes` row per card
  with `run_id`, `kind`, `old_due`, `new_due`, and the absolute days moved. Stability,
  difficulty, steps, review logs, and planning tables are untouched.
- **Pos semantics change.** Only rows with `run_id IS NULL` — manual unified Reschedule —
  increment the Browser's `postponed_count`. Mercy rows are audit history but not the
  user-neglect signal that may later drive priority. The filter becomes
  `kind='postponed' AND run_id IS NULL` in `infrastructure/content/browser_index.py` and
  `SqlScheduleChangeRepository.count_for_card`; the Browser projection is rebuilt by the
  migration and the migration test's schema head moves to 36.
- `POST /v1/mercy/runs/{run_id}/undo` appends reverse rows with the same `run_id` and
  restores due days for cards that still have the run's `new_due` and have not been
  reviewed since. Other cards are left and reported as a partial undo. Run status becomes
  `undone` or `partially_undone`; history is retained and never purged.
- Concurrency uses the card's existing compare-and-set/version path. The apply path is one
  UnitOfWork; no review or FSRS state is written.

### 5. On-demand and automatic modes

- **On-demand.** A shared `MercyDialog` in `src/shell/mercy/` opens from the Browse menu
  bar, the Review menu, Settings, and the **right-click context menus** of the Browse card
  table and Quick Search. It contains the capacity editor (fixed, weekday, date overrides),
  the horizon and spillover controls, the preview, Apply, and Undo. It does not reuse or
  duplicate the unified Reschedule dialog.
- **Context-menu scope.** Invoking Mercy from a right-click opens the window scoped to the
  current selection: Browser card IDs, or Quick Search note IDs resolved by the backend to
  their active cards. The window opens on the **Selected cards** scope and offers a
  **Whole collection** toggle; menu-bar, Review, and Settings invocations default to whole
  collection. In a selected scope, only the selected cards are movable; every other due
  card remains fixed demand, so the preview can report a residual if the selection cannot
  absorb the day's excess. New, learning, suspended, buried, and soft-deleted selected
  cards are not movable and are reported, not silently dropped.
- **Automatic.** Off by default. Settings → Mercy holds the switch and the thresholds. On
  the first workbench open of each study day, the client calls an idempotent
  `POST /v1/mercy/auto`; the server decides whether to apply a run, return a no-op, or
  return a hint. The user sees a banner with the summary and Undo, and every run appears
  in history. No due date changes silently.
- **Eligibility.** Auto applies only when all hold:
  - no active exam plan;
  - `E ≥ 10` cards;
  - `E / demand ≥ 5%` over the horizon;
  - the optimized plan lowers weighted cost by at least 5% versus doing nothing;
  - not within the 3-study-day cooldown, unless `E` has grown to at least 1.25× the
    residual the last run left, or the last run was undone;
  - at most one auto run per study day.
  After three consecutive auto runs, auto stops and warns that capacity is structurally
  below demand; moving cards daily would hide that fact.
- **Exam plan.** All mercy paths — preview, apply, and auto — are blocked while a plan is
  active. Active means not completed/archived; a stale plan still blocks until the user
  resolves replan or continue (ADR 0019). The API returns a conflict code; the UI disables
  the action with an explanation. exam_revision already shapes load toward its goal.
- **Active session.** Mercy may run mid-session. Existing session reconciliation resolves
  cards whose due day moved out of the day; the preview reports how many planned items
  that will affect.

### 6. Settings and UI placement

- A nested `mercy` object on `GET/PATCH /v1/settings`, saved with the existing user-settings
  version compare-and-set and not exported with the library, contains: the three capacity
  layers, horizon, spillover, `auto_enabled`, and the thresholds (`min_excess_cards`,
  `min_excess_ratio`, `min_improvement_ratio`, `cooldown_days`,
  `consecutive_run_limit`).
- The **Mercy window owns the capacity editor** (weekday pattern, date overrides, fixed
  default) and the per-run horizon/spillover controls, because those are the parameters of
  the mercy task. Edits persist to the same user settings, so automatic mode uses them.
- **Settings → Mercy** owns the automatic switch and thresholds, shows a read-only capacity
  summary, and links to the window ("Configure capacity"). This avoids two competing
  editors.
- A new `mercy` help topic and `HelpButton` explain the cost model, the capacity layers,
  auto thresholds, and the exam-plan block.

### 7. Data and interfaces

- Migration `0038_mercy` (schema 36):
  - `mercy_settings` — one row per user, the layers and thresholds, `updated_at`;
  - `mercy_runs` — `run_id`, `user_id`, mode, timestamps, horizon and spillover, status,
    and a summary JSON;
  - a nullable `run_id` on `card_schedule_changes`, referencing `mercy_runs`; existing
    rows stay NULL, so manual Reschedule keeps incrementing Pos;
  - a Browser-projection rebuild that counts only NULL-`run_id` postponements.
- API: `POST /v1/mercy/preview`, `POST /v1/mercy/apply`, `POST /v1/mercy/auto`,
  `POST /v1/mercy/runs/{run_id}/undo`, `GET /v1/mercy/runs`, plus the nested settings
  object. Preview and apply accept an optional scope — exactly one of `card_ids` or
  `note_ids`; omitted means the whole collection. Note IDs resolve to active cards
  server-side. Contract order: edit API → `pnpm openapi:export` →
  `pnpm client:generate` → `pnpm client:typecheck` → `pnpm client:test`.
- Modules: a new `modules/mercy/` application service and pure optimizer; content
  settings/repository/UnitOfWork additions; the fsrs adapter gains a batched
  retrievability path and the user-level capacity claim; sessions consume the effective
  allowance; the workbench gains `shell/mercy/`, a settings section, and menu/status entry
  points.

### 8. Invariants

- Due day only; never FSRS state, review logs, or plan tables; schedule changes are
  append-only.
- Every row and query is user-scoped. Capacity dates are stored study days; no timezone or
  day-start rule is re-derived in SQL or the frontend.
- Priority and randomization never change FSRS state or the selected card set beyond this
  plan; priority is only a cost weight.
- One UnitOfWork per apply; compare-and-set on cards; idempotent retries; the single error
  envelope; no SQL/ORM leakage.
- Portable SQLAlchemy types, UTC instants, reversible migration; the OpenAPI snapshot is
  regenerated, never hand-edited.
- No silent replan: every automatic run is visible, summarized, and undoable.

## Consequences

- Under a capacity deficit some forgetting is unavoidable. Mercy minimizes the weighted
  shortfall; it does not eliminate it, and the preview states the cost honestly.
- The first structural change is **capacity enforcement**: effective review allowance
  becomes `min(preset reviews_per_day, remaining user capacity)`, and new cards receive
  only leftover capacity. This makes the plan and the session agree. It is a behavior
  change for libraries that set both a preset allowance and the new user capacity.
- New cards are no longer reserved ahead of due reviews. This protects recall and is the
  intended meaning of "least adverse"; a user who wants a new-card allocation can lower the
  capacity or the preset's new allowance.
- Bulk mercy moves no longer inflate the Browser's Pos column. The per-card history stays
  complete through `card_schedule_changes` and the run record.
- Auto mode introduces churn risk; the thresholds, cooldown, and consecutive-run guard are
  the mitigation, and structural deficits surface instead of being papered over.
- The cost model is an immediate-retention proxy. It is deterministic and explainable, but
  it does not value the long-run review workload of a shifted interval.
- Performance: retrievability is needed for each movable card on candidate days. The
  adapter must batch card/preset context, and the optimizer must not call the engine per
  card per day through a fresh UnitOfWork. The horizon is small (10–24 days), so this is
  bounded.
- Schema coordination: `card_schedule_changes` is shared with the unified Reschedule work;
  the nullable `run_id` and the Pos rule must land together with the projection rebuild.
- Deferred: per-deck capacity, sibling dispersion, a server-side background worker (auto is
  client-triggered on first open and therefore has no scheduler dependency), long-run
  workload modeling, and notifications outside the in-app banner/history.

## Alternatives considered

- **Anki-style maximum reviews/day only** — rejects claims and leaves an unbounded overdue
  pile; placement is decided by queue order. Rejected as the planning mechanism; the
  per-preset allowance remains as an execution cap.
- **Per-card postpone / unified Reschedule** (ADR 0093) — manual and objective-free. Kept
  for deliberate single-card edits; not the batch solution.
- **Merge mercy into exam_revision planning** — the plan optimizes toward a fixed deadline
  and writes planning tables, not due days. The owner chose exclusivity: mercy is
  unavailable while a plan is active.
- **FIFO cap only** — enforce capacity in the queue without moving due days. It avoids
  schema work but produces the same unbounded overdue debt and no multi-day forecast.
  Rejected.
- **Exact min-cost flow** — a valid future upgrade if the greedy marginal pass proves
  materially suboptimal. Greedy is chosen for explainability, determinism, and the small
  horizon.
- **Per-card relative delay (the original mercy note)** — superseded by capacity-aware
  horizon redistribution. The name "mercy" is retained.

## References

- ADR 0012 — Priority model and session ordering
- ADR 0013 — Desired retention scopes and rescheduling
- ADR 0018 — Daily-limit accounting and the session queue
- ADR 0019 — Statistics, plan staleness, and notifications
- ADR 0045 — Review stream, sets, and sessions
- ADR 0091 — Browser column model, derived metrics, and postpone
- ADR 0093 — Unified Reschedule action
- `fsrs_core` `SchedulerEngine.retrievability`
