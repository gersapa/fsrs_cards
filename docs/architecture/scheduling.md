---
title: "Scheduling"
summary: "Memory scheduling and parameter optimization — fsrs-full (import package fsrscore). Decides when a card is due and owns stability, difficulty, state, reps,…"
status: "Active"
date: "2026-11-23"
---

# Scheduling

- **Status:** Architecture of record for memory scheduling, the sessionless review stream,
  composable sets, weighted/ahead/filtered review, and daily accounting. Current slice state
  lives in `docs/tasks/slice-roadmap.md`. Group/session retention precedence remains pending
  (G-002); exam planning is advisory through the read-only optimizer adapter and plan store
  (ADRs 0174–0184). Card ordering uses app-owned importance tiers (ADR 0205), not FSRS
  inputs.
- **Date:** 2026-11-23

## Responsibilities

1. **Memory scheduling and parameter optimization** — `fsrs-full` (import package
   `fsrs_core`). Decides when a card is due and owns stability, difficulty, state, reps,
   lapses, review logs, and the preset optimizer.
2. **Incremental reading** — not implemented and out of scope. There is no article or
   extract scheduler in this product.

Exam planning was removed with the `exam_revision` integration (ADR 0172).
`fsrs-exam-optimizer` has a read-only app adapter with `/v1/exam-plans` create/latest/replan,
the advisory `exam_plans` store, the Exam planner pane, and a read-only comparison route
(ADRs 0174–0178, 0183). Real reviews still go through `ReviewService`.

## Memory scheduling

The app implements the `fsrs_core` persistence ports against SQLite:

`CardRepository`, `ReviewLogRepository`, `PresetRepository`, `UserSettingsRepository`,
`UnitOfWork`, `UnitOfWorkFactory`, `DailySlotKind`.

Acceptance gate: `fsrs_core.testing.contracts.run_store_contract()` passes, plus
SQLite-specific concurrency, pagination, and round-trip tests.

Review submission (`ReviewService.submit`) runs in one UnitOfWork:

1. optional idempotency lookup by client-supplied `review_log_id`;
2. load card, preset, settings;
3. reject a review earlier than `last_review`;
4. optional optimistic-version check;
5. resolve effective retention (card → deck → preset);
6. compute study/engine elapsed days;
7. claim the card’s deck NEW/REVIEW daily slot keyed by the stored study day;
8. call the FSRS engine;
9. apply the due policy;
10. save the card with compare-and-set and append the log;
11. commit, or roll everything back.

Rules the app must not break:

- Store UTC instants plus the already-computed `study_day`; never re-derive timezone or
  day-start rules in SQL or the frontend.
- Learning/relearning reviews bypass daily limits; learning grace keeps same-day steps at
  engine elapsed 0.
- Review logs are append-only and carry `sequence`, preset version, parameter hash, and
  before/after state. `sequence` is the card's append order and is unique per card even
  after a reset (ADR 0180); it is not the FSRS `reps` counter, which a reset zeroes. A reset
  keeps the logs and returns the card to NEW, and full-history rescheduling replays only the
  current episode. Two exceptions exist: the user-confirmed **Delete permanently**
  action in the content Recycle Bin, which erases the selected cards' logs and related
  rows in one transaction (ADR 0152), and the reviewer's one-step undo (ADR 0164), which
  restores the card from the log's before-state and removes only the card's latest log.
  Undo never recomputes FSRS math; it restores the stored pre-review row, holding the
  previous `due` and `last_review` in `review_undo_snapshots`.
- Do not call `fsrs_core._native`, py-fsrs, `Card.to_dict`/`from_dict`, or
  `Scheduler.reschedule_card`. `PyFsrsEngine` (now the Rust engine) and `RustOptimizer`
  live inside `fsrs-full`; the app receives them through ports.
- Do not increment versions by hand; `save(expected_version=...)` owns that.

### Daily limits (ADR 0196)

- Limits apply to each card’s **immediate deck**. Precedence is today-only override → deck
  override → the deck’s preset limit, resolved per field. There is no limit inheritance down
  the deck tree.
- `deck_daily_limits_today` stores today-only caps with the stored `study_day`; rows are
  ignored once the day advances and are never part of a library archive.
- Normal, stream, and weighted planning caps each deck’s candidate pool by its remaining
  budget; learning and relearning cards stay uncapped. The session `new_limit`/`review_limit`
  overrides are one total across the plan, not once per deck.
- Filtered and ahead reviews stay outside new/review allowances (ADR 0018).
- The submit claim receives the card’s deck scope and effective limits, counts that deck’s
  stored-day logs (excluding ahead/filtered), and raises `DailyLimitExceeded` with the
  deck/today limit. The sibling scheduler is unchanged.

### Preset optimization

`ContentService` receives a `fsrs_core.ports.optimizer.ParameterOptimizer` from the
composition root and calls `RustOptimizer.optimize` over one preset's review logs. The
returned `OptimizationFit` supplies the 21 weights, review/card counts, and duration; the
service then applies the weights through the normal preset compare-and-set and appends a
`preset_optimizations` row. Fitting never schedules a card and never persists by itself.
The 400/1,000-review thresholds and the "30 days and twice the reviews" due rule live in
`fsrs-full`; the overview's SQL counts are evaluated against the same thresholds.

### Simulation and forecasting

`fsrs-full` also exposes a read-only forecast and simulation surface: schedule and upstream
workload projections, retention comparisons, what-if scenarios, and synthetic histories.
The app uses the schedule and upstream forecasts and the retention grid through
`modules/simulation/` and the Simulation panel (ADR 0109); they never write cards, review
logs, presets, or settings. The scoped wrapper, endpoints, panel, and dependency/pin notes
are in [Simulation](simulation.md).

## Sessions and the queue

A **session** is an explicit bounded block: a scope, composable set axes, settings, and a
seed. It is not a deck. Ordinary review does not create one; it uses the review stream.
ADR 0045 replaces the `mode` enum with four independent axes:

- **scope** — the shared filter grammar (deck subtree, tag, saved group, explicit cards,
  or a Browser search query);
- **weights** — optional deck weights from a profile and/or per-deck overrides. A set with
  weights is a weighted allocation and requires a positive target;
- **ahead** — optional ahead horizon/target on a set that selects due cards;
- **target** — an optional quantity bound. For a weighted set it drives the allocation;
  for any set it caps the planned items.

A scope may also carry a **query** in the Browser grammar. It is resolved server-side by
`ContentService.search_card_ids` and intersected with the other selectors, so a parent
`tag:` includes descendants (unlike the exact `tag` field), and active-deck, suspension,
and soft-delete rules still apply. The query is additive in the stored scope JSON; older
sessions load it as absent (ADR 0057). The scope may also carry the same derived RSD
condition as the Browser (`{ target_date, min, max, mode }`), so a session started from an
RSD-filtered table reviews exactly the visible cards; older scope JSON loads it as absent
(ADR 0170). RSD is resolved by the content service beside the query, never in the grammar.

**Filtered** is the scope's universe flag: `filtered: true` selects every matching card
(learning/relearning, review, and new only when `include_new` is explicitly enabled; an
omitted toggle means no new cards for a filtered set). Its items are tagged `filtered` and
bypass the daily allowance at the claim level.

Filtered and weighted are combinable (ADR 0015's exclusion is lifted). The weight ratio is
resolved over the first-level deck branches present in the filtered universe: the selected
decks when the scope is deck-only, otherwise each card's top-level ancestor. A branch with
no eligible member receives no slots and the allocation reports the unallocated remainder.
NEW cards stay outside a weighted allocation; learning cards are shown outside it.

### Review stream (Slice 13, ADR 0045)

Ordinary review is sessionless:

- `GET /v1/review/queue` accepts an optional `deck_id` (subtree) and `include_new`. It
  composes the due candidates with the same inputs as `_plan` (`_plan_inputs` and
  `_due_candidates`) and orders them with `order_candidates` under the default
  `SessionSettings`, seeded by `stream_seed(user_id, study_day)` so reloads are stable
  within a study day. It loads rendered content once and writes nothing.
- REVIEW cards are due for their whole study day (`due < next study-day start`, ADR 0087),
  matching the Today buckets and the deck list; both leave out new, suspended, and buried
  cards. LEARNING and RELEARNING stay instant-based
  because their steps are minute-level. The header's "due" figure is learning + review,
  while new cards are listed separately.
- `POST /v1/reviews` accepts `session_id: null`. The card must be active content and not
  suspended; the review goes through `ReviewService` with normal daily-slot claims, writes
  no `review_session_items` row, and returns `session: null`. Statistics report the log as
  `normal` (untagged logs are added to the `normal` count).
- `POST /v1/presentations` accepts `session_id: null`; the presentation links to the review
  log atomically through the same commit hook used by sessions.
- Sessions remain for filtered, weighted, ahead, and explicit scoped sets started by the
  Start Session launcher. Study Now scopes the stream to a deck and does not create a
  session; a query-scoped Study Now (a tag summary) opens an ad-hoc queue over the query
  (ADR 0204) and leaves a running set untouched. A deck-scoped Study Now first pauses the
  running set under the one-running-set rule below rather than refusing; the paused set
  stays resumable from Session History.
- A paused session is not shown in Review; resume it from Session History.

### Ad-hoc review modes (ADR 0204)

Browsing and Quick Search review actions no longer create a filtered set. They use the
read-only `POST /v1/review/queue` with the Start Session scope plus
`mode: "standard" | "forced" | "cram"`:

- **Standard** is the due stream: learning/relearning due now, review cards due for the
  study day, and new cards within the daily/per-deck limits.
- **Forced** adds every learning/relearning card not reviewed today (even with a future
  step), every due/overdue review card, and every new card; it bypasses the review and new
  limits. It does not add review cards that are not due yet.
- **Cram** includes every active card in scope — new, learning, and review — regardless of
  due date or today's reviews, with no limits.

`POST /v1/reviews` gains `bypass_limits` for Forced; it is rejected with a non-null
`session_id`. `POST /v1/reviews/cram` grades one Cram card:

- The first grade of a card in the stored `study_day` is authoritative: a normal full
  `review_logs` row and FSRS update, bypassing daily claims. The check counts logs from any
  mode, so a card already reviewed today is practice-only.
- Every later same-day Cram grade writes nothing: no log, no card update, no daily claim,
  no statistics/optimizer/planner input. The response carries the FSRS preview for the
  chosen rating.
- The check and authoritative insert share one write transaction. Undoing the authoritative
  log removes it, so the next Cram grade can become authoritative again.

An ad-hoc action never pauses or creates a session. It takes over the Review panel
temporarily and returns to the running set when the queue ends or is exited. The Cram queue
is held locally so repeat passes do not depend on server state.

### Sets and session lifecycle (Slice 15, ADR 0045)

- Scope JSON supports deck/subtree, tag, saved group (snapshot or dynamic), and explicit
  card selection, combined by intersection over active content definitions.
- The app’s `SessionQueueService` builds candidates from
  `CardRepository.list_due_cards`/`list_new_cards`, filters them through the content scope,
  applies per-deck new/review allowances and session overrides (unless filtered), then
  orders them with pure functions. `QueueService.get_counts`/`get_queue` are not used.
- Category order A (learning → review → new) or B (learning → merged review/new);
  importance-first (tier a first) or due-first; learning always stays ordered first.
- Randomization modes off, within-band shuffle, and an exploration quota, all seeded from
  the stored session seed. Randomization changes order only.
- Planned items persist with ordinals, original due, and the session study day. Reviews
  mark the item `reviewed` and link the append-only log in the same transaction as the card
  update; the session auto-ends when no planned items remain.
- **One running set:** a partial unique index enforces one active status per user. Starting
  another set **pauses** the running one, and resuming a paused set **pauses** whichever
  set is running. Several sets may be paused; none is abandoned by another starting.
- **Reconciliation on open and resume:** every planned item is checked against current
  state whenever an active set's state is read and when a paused set is resumed (browsing
  history does not mutate a paused set). Missing/soft-deleted, suspended, or buried cards
  resolve the item. An `ahead` or `filtered` item resolves when
  `last_review > queue_as_of` (reviewed outside the set).
  Any other item resolves when the card is no longer due: REVIEW members stay due through
  their study day (ADR 0087), while a LEARNING/RELEARNING member resolves when its
  minute-level step is not yet due. A card that is due again — including a same-day
  learning repetition — stays pending. Resolved items are stored as skipped, progress is
  reported as **remaining**, and a set with no pending item completes.
- `SETTINGS_SCHEMA_VERSION` is 2; the session settings JSON carries the resolved
  composition (`filtered`, `weighted`, `target_count`, `weights`, ahead, profile) alongside
  the ordering settings. Older schema-1 rows remain readable.
- **Recycle bin (ADR 0081):** deleting a session sets `deleted_at` and hides it from every
  normal read; an `active` set is paused first, and paused/ended/abandoned statuses are
  preserved. Restore clears the flag without changing status, so a restored paused set can
  resume. Permanent delete removes the session and its item rows but never the review logs;
  losing the item tags means that session's ahead/filtered logs count as normal for daily
  allowances and the statistics kind breakdown afterward. Deleted sessions are frozen: the
  bin read skips reconciliation. There is no automatic purge.

Still pending: group/session retention precedence. The Decks sidebar's **Exam optimized**
Study Mode is available when an exam plan exists; a start performs at most one rolling replan
when the plan is stale, has no today action, or is out of budget, then starts or falls back
(ADRs 0179, 0181). A study-day change ends the session with `optimizer_rollover`, and the next
start uses the refreshed plan.

### Optimizer sessions (ADR 0179)

- `StartSession` accepts `optimizer` (latest plan) or `optimizer_plan_id` (explicit plan).
  The mode is `optimizer`, items are tagged `source_kind='optimizer'`, and the queue is
  today's plan action order after re-validating cards against the current snapshot.
  Plan order is authoritative; the normal ordering/randomization functions are not applied.
  The plan action field is **`plan_order`**; the read-only adapter reads the sibling's
  `priority` and accepts a legacy stored `priority` when `plan_order` is absent. The snapshot
  passes the resolved importance tier (1–3) as `user_priority`, scope metadata only.
- The queue is trimmed to the plan's remaining attempt cap after subtracting attempts used
  since plan creation. Metadata is stored in `settings_json['optimizer']` so submission can
  enforce it without reading the plan tables.
- A missing latest plan, stale fingerprint, non-`feasible`/`partial` status, absent today
  day, empty eligible set, or exhausted cap falls back to a normal due session and records
  `coverage_json['optimizer_fallback']`. An explicit unknown plan is a 404.
- Optimizer sessions never combine with `filtered`, weights, or ahead options.
- The session summary exposes `optimizer_budget` (`plan_id`, `study_day`, `attempt_cap`,
  `attempts_used`, `remaining`). The commit hook updates
  `settings_json['optimizer']['attempts_used']` after each real review, so the Study Mode
  header counts down without reading the plan tables.
- The four-policy comparison (`compare_for_user`) is exposed read-only by
  `POST /v1/exam-plans/compare`; it never persists a plan or writes cards, `due`, or review
  logs (ADR 0183).
- A policy-backed plan stores `policy` and its sampling options in `request_json` and sets
  `optimizer` to the policy id. Replan and rolling replan re-evaluate the stored policy;
  `NO_REVIEWS` and non-feasible/partial results are rejected (ADR 0185). No schema change.
- An opt-in profile setting can roll over an expired optimizer session during review: the
  shell ends it with `optimizer_rollover`, refreshes once for stale or empty plans (never an
  exhausted budget), and starts today's session. The backend is unchanged (ADR 0186).
- An opt-in profile setting can also refresh the running queue in place
  (`POST /v1/sessions/{id}/optimizer-replan`, ADR 0195). Every N attempts, or after the queue
  plan is 20 minutes old, the backend builds a plan from the session's immutable budget anchor,
  follows the current chain tip with a compare-and-set, and reconciles pending items in one
  locked transaction. Reviewed items are immutable, skipped items are never resurrected, the
  first planned item is protected, and the budget cap and cumulative used count never reset.
  Expected failures are typed `unchanged` outcomes; the session id does not change.
- Plans and comparisons accept `personalized_model` (default `false`). The adapter reads the
  user's reset-safe observations, calls the optimizer's `select_grade_model`, and passes the
  selected model to `optimize_schedule`, `compare_policies`, or the rolling replan. The
  response carries the full selection disclosure (`mode`, `personalized`, sufficiency
  reasons, calibration report, warnings). A plan persists it in its result snapshot, stores
  the flag in its request payload so Replan and Rolling replan reuse it, and stamps the
  grade model's id, version, source, artifact hash, calibration label, and `personalized`
  flag in dedicated columns so replaying a plan does not depend on the JSON shape (migration
  `0053_exam_plan_grade_model_provenance`, ADRs 0188/0190). Personalized fitting is opt-in
  and sample-gated; the generic preset remains the default. Both engines consume the selected
  model: since the optimizer's `greedy_v2` engine (ADR 0193), a greedy plan ranks by expected
  gain over the same grade model as Monte Carlo, so the old greedy-ignores-personalization
  warning is gone. The snapshot supplies each LEARNING/RELEARNING card's latest submitted
  rating as `last_rating` (from the canonical review-log order); without it the library warns
  and falls back to the model's Again-conditioned row. Greedy results now report
  `engine_id="greedy_v2"`, `estimate_kind="expected_gain_proxy"`, and changed predicted
  recall, priorities, and run ids; historical `greedy_v1` results are not reproducible.
- A local profile can load a previously exported observations artifact at
  `POST /v1/exam-plans/grade-models`. The adapter validates the export, checks it belongs to
  the caller, fits `select_grade_model(..., personalized_opt_in=True)`, and discards the
  review rows. Only the aggregate model (probabilities/counts), disclosure, and content-free
  export metadata are stored in `exam_grade_models`; plans and comparisons select one with
  `grade_model_artifact_id` and reuse it without refitting. The endpoint returns 403
  `local_only` in bearer/hosted mode, and a stored model takes precedence over the live-history
  checkbox (ADRs 0187/0191).

### Importance ordering (ADR 0205)

- A card's tier resolves as explicit card tier > explicit note tier > c. The stored tiers
  are 1–3; the API exchanges `a`/`b`/`c`.
- The numeric ordering value comes from the global `importance_labels` rows (default
  Vital 9.0, High-Yield 5.0, Testable 2.0; integer tenths 1–99, ordered a > b > c).
- In a **single-deck** scope the effective weight is
  `resolved value × branch_importance_tenths / 50`, where branch importance is the deck's
  value on the same 10–99 tenths (1.0–9.9) scale (default 50). In a **multi-deck or filtered** scope
  the effective weight is the resolved card value alone.
- Review keys: importance-first `(effective_value, due, card_id)`, due-first
  `(due, effective_value, card_id)`. New keys: `(effective_value, created_at, card_id)` or
  `(created_at, effective_value, card_id)`. Learning stays first.
- Sessions load the three label values once, carry the resolved tier and effective value
  on each candidate, and recompute when a label, note tier, or deck branch
  importance changes. Weighted allocation (ADR 0015) is unchanged and does not read
  importance.
- No path writes `due`, stability, difficulty, retention, intervals, daily limits, review
  logs, or FSRS parameters because of importance.

### Weighted review (slice 5)

- Weighted sessions are deck-scoped and require a target count. NEW cards are excluded;
  learning/relearning cards are included outside the allocation and may exceed the target.
- Weights come from a reusable profile and/or per-session overrides, stored as integer
  tenths. Each deck resolves to its nearest explicit weight up the deck chain; absent
  inherits and explicit `0` excludes. All-zero weights are an error.
- The pure allocator (`modules/sessions/weighted.py`) uses largest-remainder rounding,
  deterministic tie-breaks, per-bucket due counts, and shared per-preset review
  allowances. Surplus after caps is redistributed by bounded water-filling; any remainder
  is reported as unallocated/shortfall in `coverage_json`.
- Selected cards are tagged `source_kind=weighted`, ordered with the session's normal
  ordering/randomization policy, and reviewed through the same `ReviewService` path.
- Ahead fill for weighted sessions is slice 6.

### Ahead and filtered review (slice 6)

- Ahead is a mode (`allow_ahead`) on normal/weighted sessions. Eligible cards are REVIEW
  only, `now < due < end_of_local_day(today + N)`; overdue cards stay in the normal queue.
  Ordering is earliest due day first, importance within the day, with a seeded shuffle
  confined to each due day. `start_ahead` plans ahead cards immediately; otherwise
  `POST /sessions/{id}/ahead` appends them when the queue empties.
- Weighted ahead fills the target remainder by deck allocation, then orders the selected
  cards by earliest due. Learning cards remain outside the allocation.
- Filtered review starts a new `filtered` session over the shared filter grammar, pauses
  the active session (ADR 0045; it no longer replaces it), includes every matching
  non-deleted card in learning/review states, and skips NEW unless `include_new` is set.
  It has no hard budget.
- Ahead/filtered submissions go through a session-scoped UnitOfWork whose
  `claim_daily_slot` returns true without incrementing. Normal/weighted claims exclude
  tagged logs in SQL, so allowances are unaffected at the claim level. Items are tagged
  `ahead`/`filtered`; idempotent retries re-link a planned item if a log pre-existed.
- Statistics break down reviewed items by session kind.
- `GET /v1/stats/overview?deck_id=…` is a read-only collection or deck-subtree summary;
  `GET /v1/stats/graphics` is a read-only view over the same logs and current card
  memory state. It answers deck/subtree and browser-search scope, resolves each card's
  preset decay for today's retrievability, and never writes cards, logs, or plans.
- `GET /v1/stats/overview` is the collection-scoped read-only companion for the Overview
  widgets: today's studied count/time, speed, remaining-time estimate, the
  New/Learn/Reviews/Due/Total counters plus mature/young/all-card totals, the done-in/on
  estimate, lifetime and past-week durations, and the one-year heatmap day list with
  daily-average, days-learned, and streak summaries.

- The app’s `SessionQueueService` builds the working set from
  `CardRepository.list_due_cards`/`list_new_cards` and `ReviewLogRepository.list_for_user`.
  **Do not use `QueueService.get_counts`/`get_queue` for session composition:** its counts
  include ahead/filtered logs and its policy cannot change caps.
- Normal ordering defaults to learning/relearning → review → new; within review/new the
  order is importance-first (default) or due-first. Exact keys are in ADR 0205.
- Weighted review allocates a target across decks by relative weights, respects per-preset
  due allowances, fills due then optional ahead, and redistributes only after deck/preset
  caps (ADR 0015).
- Ahead/filtered logs are real reviews. They are excluded from normal daily allowances at
  the **claim** level and included in statistics, replay, and capacity with an item-kind
  breakdown (ADR 0018).
- Importance is app-owned and never changes FSRS state. Desired retention is resolved
  app-side into one scalar and passed as `deck_retention_override` on submit, preview, and
  reschedule (ADR 0013).
- Review submission still calls `ReviewService` with the real timestamp.
- The **card-level Reschedule** action is separate: `POST /v1/cards/{id}/reschedule`
  sets an absolute study day (`days` from today or `date`), moves only `cards.due`, and
  keeps stability, difficulty, steps, and review logs untouched; it also unburied the
  card. It classifies the target against the card's own due day as postponed, advanced, or
  unchanged, refuses new cards, and rejects a target before today. Postponed and advanced
  moves append one `card_schedule_changes` event; only postponed increments the per-card
  `postponed_count` that the Browser projects. Automatically adjusting importance from that
  count is pending resolution (ADR 0091).

## Daily-limit accounting

- `ReviewService.submit` claims NEW/REVIEW slots before the engine; learning/relearning
  bypass the preset claim.
- The SQLite adapter’s `claim_daily_slot` counts matching logs atomically and excludes logs
  tagged `ahead`/`filtered` for normal/weighted submissions. Optimizer-tagged logs are not
  excluded: they consume preset slots like normal work.
- Optimizer sessions add a second, all-attempt cap. The commit hook counts every review log
  for the plan day with `review_time >= plan_created_at` (learning/relearning included) and
  rejects when the count exceeds the stored cap. The rejection rolls back the whole
  submission. Retries with the same log id skip the check, and a different study day raises
  `OptimizerSessionExpired`.
- Ahead/filtered submissions use a session-scoped `UnitOfWorkFactory` wrapper whose claim
  returns true without incrementing. The wrapper forwards every repository and transaction
  method.
- The tag row is written as a pending session item before submit and confirmed after; the
  idempotent retry path reuses the pre-generated `review_log_id`.
- `count_reviews`/`count_new_introduced` stay faithful to the store contract; display
  counts are computed by the session queue.

## Time

- Study day = local date, shifted back one day when the local hour is before
  `day_start_hour`.
- DST gaps/overlaps follow `StudyCalendar`; a 23h or 25h day is one study-day step.
- Tests must cover DST transitions and non-hour offsets when scheduling code changes.
