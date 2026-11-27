---
title: "Slice Roadmap and Handoff"
summary: "Current work, delivery log, resume instructions, and verification commands for fsrs_cards."
status: "Active"
date: "2026-11-26"
---

# Slice Roadmap and Handoff

## Current work — Review interaction and optional optimizer improvements

- **2026-11-26 — Whole-repository audit follow-up (ADRs 0209–0210, schema 60).**
  Documentation drift, confirmed correctness/security findings, scale limits, review
  transition flicker, statistics projections, next-card review delta, desktop export
  streaming, collision-proof dev tooling, and the hosted two-account review were delivered
  from the [audit ledger](2026-11-26-whole-repo-audit-ledger.md). Schema 59 added
  `statistics_review_buckets` (ADR 0209); schema 60 adds
  `users.statistics_rule_version`, makes stale projections read the exact raw log, and adds
  `scripts/recompute_statistics.py` (ADR 0210). Hosted sign-out seals account-scoped
  browser data with a per-account key (ADR 0211). D-22 (PostgreSQL) remains deferred.
  Records: [decided-work plan](2026-11-26-audit-decided-work-plan.md),
  [performance plan](2026-11-26-post-audit-performance-plan.md),
  [follow-up plan](2026-11-26-post-audit-followup-plan.md), and
  [hosted deployment review](2026-11-26-hosted-deployment-review.md).

- **2026-11-26 — Ad-hoc Standard, Forced, and Cram review (ADR 0204).** Browser
  selection and its row menu, Quick Search Review, and query/tag Study Now no longer start
  a filtered session. They open the read-only `POST /v1/review/queue`: Standard is the due
  stream; Forced adds all new cards and all learning not reviewed today and lifts the daily
  limits; Cram includes every active card in scope regardless of due or today's reviews.
  `POST /v1/reviews/cram` schedules only the first grade of a card per stored study day;
  later same-day grades are practice-only (no log, card update, claim, statistics, optimizer,
  or planner input) and return the FSRS preview. Review holds the queue temporarily and
  leaves a running session active; `bypass_limits` on review submit is limited to
  sessionless Forced. Traceability: ADR 0204 →
  `modules/sessions/{api,service,schemas}.py`,
  `modules/reviews/{api,service,schemas,models,errors}.py`,
  `infrastructure/fsrs_adapter/repositories.py`,
  `apps/workbench/src/shell/{adHocReview.ts,events.ts,Workbench.tsx}`,
  `panels/{browse/BrowsePanel.tsx,browse/{browseMenuModel,rowMenuModel}.ts,quickSearch/QuickSearchPanel.tsx,overview/OverviewPanel.tsx,review/{ReviewPanel.tsx,reviewSummary.ts}}`,
  `tests/{adHocReview.test.ts,browseInteraction.test.ts,reviewSummary.test.ts}`,
  `e2e/ad-hoc-review.spec.ts`; docs `decisions/0204-*`,
  `architecture/{scheduling,workbench}.md`, `testing.md`,
  `help/{browse,review,decks}.md`. Record:
  [2026-11-26-ad-hoc-review](slices/2026-11-26-ad-hoc-review.md). Evidence (2026-11-26):
  the scoped backend gate passes (ruff, mypy, sessions/reviews/architecture/OpenAPI
  suites); `pnpm ci:frontend` passes (client 59 tests, workbench 1274 tests, both
  typechecks, Vite build); the four affected Playwright specs pass 44/44. The full
  `ci:backend` suite passes (1,444 passed, 7 skipped).

- **2026-11-26 — Escape after a grade returns to the summary (ADR 0207).** During the
  graded pause, Escape applies the held queue exactly as **Next card** does and opens
  the summary; the grade stays written, and the last card now ends on the summary
  instead of an inert Escape. The summary's Next card opens the following front, and
  Focus/Theater still back out one step per Escape. Record:
  [2026-11-26-escape-after-grade-summary](slices/2026-11-26-escape-after-grade-summary.md).

- **2026-11-26 — Review grading-button styles.** Settings → Appearance → **Grading
  buttons** offers **Tinted fill**, **Soft wash** (default), and **Tinted outline**. The
  choice is one profile-local value, independent of the color theme; fixed Again/Hard/
  Good/Easy hues mix with the active theme surfaces, labels and intervals are centered,
  the single Next card / Show answer action follows the same style at its existing size,
  and the settings section previews each style with four chips and the single action. Record:
  [2026-11-26-review-grading-styles](slices/2026-11-26-review-grading-styles.md).

- **2026-11-25 — Review action bar and card-copy shortcut.** One fixed Review action slot
  holds **Next card** on the summary and graded pause, **Show answer** on the front, or the
  four ratings on the answer side. The rating row is centered and capped at four 120px
  buttons; the single button matches the row's width and 45px height, and the flag/menu
  controls sit beside it. Summary **Space/Enter** starts the queue, leaving Focus/Theater
  restores Escape, and **Ctrl+Alt+C** selects and copies the clicked card side. Record:
  [2026-11-25-review-action-bar](slices/2026-11-25-review-action-bar.md).

- **2026-11-24 — Importance tiers replacing card priority (ADR 0205, schema 55; deck
  default removed by ADR 0206, schema 57).** Card
  priority 1–5 is replaced by three global, editable importance tiers — **a** Vital (9.0),
  **b** High-Yield (5.0), **c** Testable (2.0) — resolved as explicit card tier > explicit
  note tier > c. The deck/subtree default tier introduced by the original slice was removed;
  there is no `deck` importance source. `decks.priority_weight` is renamed
  `branch_importance_tenths` (1–99, default 50), composing with the card value as
  `value × branch / 50` only in single-deck scopes. Note defaults and card overrides remain,
  and the Browser bulk menu offers **Set note importance** (all sibling cards inherit) and
  **Set card importance** (selected cards override, the direct/default action).
  Ordering/allocation only: due,
  stability, difficulty, retention, intervals, daily limits, review logs, and FSRS
  parameters are untouched. The API exchanges tier letters while storage uses 1–3;
  migration `0057_importance_tiers` resets old card priorities to c and maps branch
  importance 0→1/100→99; migration `0059_remove_deck_default_importance` drops
  `decks.default_importance_tier`. Formats stay v3 (`.fsz`/`.fszd`, library JSON, `.fszc`)
  with v1/v2 read-reset and a reported count; export omits the retired deck field and
  import ignores it. The app-facing exam-plan action field becomes
  `plan_order`; the read-only optimizer keeps `priority`/`user_priority` and receives the
  resolved tier as scope metadata. No sibling repository change. Record:
  [2026-11-24-importance-tiers](slices/2026-11-24-importance-tiers.md). Sibling handoffs:
  [fsrs-full](handoffs/2026-11-24-importance-tiers-fsrs-full.md) and
  [fsrs-exam-optimizer](handoffs/2026-11-24-importance-tiers-fsrs-exam-optimizer.md).

- **2026-11-24 — Review Focus and Theater modes (ADR 0200).** Review gains two
  session-only presentation modes. **Focus** makes the mounted Review panel a fixed
  full-window surface while keeping its own header. **Theater** renders the same Review
  surface inside a borderless in-app floating window over a dark scrim: centered at the
  configured maximum width (60% of the screen by default) and 80% height, movable by its
  grip, resizable from its corner, with backdrop transparency (default 30%) and maximum
  width (default 60%) stored profile-locally
  in Settings → Appearance → Review theater. F/T toggle them, the Review header and command
  palette expose them, and Escape backs out one step (answer → question → summary → leave
  the mode). The mode never writes the Dockview layout, card, queue, or session, so exiting
  restores the same card, answer side, typed text, timer, and session. Record:
  [2026-11-24-review-presentation-modes](slices/2026-11-24-review-presentation-modes.md).

- **2026-11-24 — Per-deck daily limits (ADR 0196).** Deck Options activates **This deck** and
  **Today only** in Daily Limits. Limits resolve per immediate deck with today-only →
  persistent deck override → the deck's preset precedence; the deck's preset (`decks.preset_id`)
  is the fallback, not the card's preset. Normal, stream, and weighted planning cap each
  deck's pool, session overrides are one total, and filtered/ahead keep the ADR 0018 bypass.
  Claims carry the card's deck scope and raise the effective limit. The panel splits **Save
  preset**, **Save deck settings**, and **Save today's limits**. Migration `0055`, schema 53,
  library schema 10. Record: [2026-11-24-deck-daily-limits](slices/2026-11-24-deck-daily-limits.md).

- **2026-11-24 — Live optimizer queue refresh (ADR 0195).** An opt-in Settings → Study
  preference refreshes an active **Exam optimized** queue in place every N attempts (default
  10) or after the queue plan ages out (20 minutes). `POST /v1/sessions/{id}/optimizer-replan`
  builds a plan from the session's immutable budget anchor, follows the chain tip with a
  compare-and-set, and reconciles pending items under a session row lock. Reviewed items stay
  reviewed, skipped items are never resurrected, the first planned card is protected, and the
  attempt cap and cumulative used count never reset. Expected failures are typed `unchanged`
  outcomes. The workbench adds `session.queueReplanned`, a live-replan controller, and the
  Settings section. This completes app-side optimizer SLICE-11 live mode; the optimizer
  library remains read-only. No migration or API version change. Record:
  [2026-11-24-live-optimizer-replan](slices/2026-11-24-live-optimizer-replan.md).

- **2026-11-24 — Greedy v2, last_rating, and optimizer re-pin (ADR 0193).** Both optimizer
  engines now receive the selected grade model; the old greedy-ignores-personalization
  warning is removed. The snapshot supplies each LEARNING/RELEARNING card's latest submitted
  rating as `last_rating` (canonical review-log order, included in the fingerprint). Greedy
  plans now use `greedy_v2`, report `estimate_kind="expected_gain_proxy"`, and change
  predicted recall, priorities, and run ids; historical `greedy_v1` results are not
  reproducible. `FSRS_EXAM_OPTIMIZER_REF` moves to `cd52c05`. Record:
  [2026-11-24-greedy-v2-last-rating-repin](slices/2026-11-24-greedy-v2-last-rating-repin.md).
- **2026-11-24 — Exam planner revision calendar (ADR 0192).** The pane defines its window
  with a revision start date and the exam date and paints off days on a whole-window
  heatmap (click, drag, shift-range, weekday rows, presets, undo), with a green first-day
  marker and a red exam day. Daily, weekday, and per-day attempt caps expand into the
  complete per-date map automatically; the allowed/blackout and per-date text fields are
  gone. The adapter rejects a window longer than 366 days, which covers create, from-policy,
  and comparison requests. No schema, migration, or API shape change. Record:
  [2026-11-24-exam-planner-calendar](slices/2026-11-24-exam-planner-calendar.md).
- **2026-11-24 — Calibration export loading and stored grade models (ADR 0191).** The local
  planner can load an `exam_calibration_observations/1` export, fit the personalized model,
  and store only aggregate probabilities/counts, disclosure, and content-free export
  metadata in the new `exam_grade_models` table (migration `0054_exam_grade_models`, schema
  52). Plans and comparisons select a stored model with `grade_model_artifact_id` and reuse
  it without refitting; the endpoint is local-mode only, and the export's review rows are
  never persisted. Record:
  [2026-11-24-calibration-export-model-store](slices/2026-11-24-calibration-export-model-store.md).
- **2026-11-23 — Persisted grade-model provenance and optimizer pin (ADR 0190).** Activated
  plans now stamp the selected grade model's id, version, source, artifact hash, calibration
  label, and `personalized` flag in dedicated `exam_plans` columns (migration
  `0053_exam_plan_grade_model_provenance`, schema 51). The adapter flattens those fields into
  the selection disclosure; the comparison section has its own default-off opt-in checkbox;
  the stale "real fitting is refused" copy now says personalized fitting is opt-in and
  sample-gated. `FSRS_EXAM_OPTIMIZER_REF` moves to `c6ada86` (loader/selection at `820a4e3`).
  Record:
  [2026-11-23-app-consumption-provenance](slices/2026-11-23-app-consumption-provenance.md).
- **2026-11-23 — Personalized grade-model opt-in (ADR 0188).** The plan and comparison
  requests accept `personalized_model` (default off). The adapter calls the optimizer's
  `select_grade_model`, passes the selected model into `optimize_schedule`,
  `compare_policies`, and rolling replan, and returns the full selection disclosure. The
  planner checkbox shows **Generic preset active** or **Experimental, small sample** with
  the failed guardrail counts; plans persist the flag for Replan and Rolling replan. No
  migration. Optimizer pin moved to `8fa55f4`. Record:
  [2026-11-23-personalized-grade-model-optin](slices/2026-11-23-personalized-grade-model-optin.md).
- **2026-11-23 — Calibration observations export (P4, ADR 0187).** The readiness CLI can write
  the canonical, reset-safe observations artifact for the optimizer, labeled `source: "real"`,
  `personalized: false`, with the real-fitting gate stated. Real fitting remains blocked on
  optimizer SLICE-07B; the `grade_model` seam is deliberately deferred. The optimizer-side
  license, CI, and real-fit decisions are in the
  [handoff note](optimizer-side-handoff.md). Record:
  [2026-11-23-calibration-export](slices/2026-11-23-calibration-export.md).
- **2026-11-23 — Opt-in automatic mid-review rollover (P3, ADR 0186).** A default-off profile
  setting lets the shell end an expired exam session, refresh the plan once (never an
  exhausted budget), and start today's session during review. The rejected grade is not
  replayed; when off, the status hint remains. Record:
  [2026-11-23-opt-in-auto-rollover](slices/2026-11-23-opt-in-auto-rollover.md).
- **2026-11-23 — Strategy to active exam plan (P2, ADR 0185).** The comparison pane can turn
  a chosen strategy into the active plan. The server re-evaluates that policy from the current
  library, supersedes the previous plan, stores `policy`/options in the request payload, and
  keeps the policy through Replan and Rolling replan. `NO_REVIEWS` and non-actionable results
  are rejected. No migration. Record:
  [2026-11-23-strategy-active-plan](slices/2026-11-23-strategy-active-plan.md).
- **2026-11-23 — Per-date attempt caps (P1).** The planner form exposes
  `YYYY-MM-DD=count` caps, validates them locally, sends the map (nulling the scalar cap), and
  forwards it to the comparison. A sparse map now returns 422 instead of 500. Record:
  [2026-11-23-per-date-caps](slices/2026-11-23-per-date-caps.md).

## Delivered program — Exam optimizer completion

- **2026-11-23 — Exam optimizer completion (ADRs 0181–0184).** Four tracks delivered:
  **A** cadence/rollover and typed session budget
  ([record](slices/2026-11-23-optimizer-cadence.md)); **B** planner scenario controls with
  review-time caps hidden per optimizer ADR-0015/0034
  ([record](slices/2026-11-23-planner-scenario-controls.md)); **C** read-only four-policy
  comparison ([record](slices/2026-11-23-four-policy-comparison.md)); **D** calibration
  readiness ([record](slices/2026-11-23-calibration-readiness.md)). The contract was
  regenerated; backend 1296 passed / 7 skipped and the frontend gate pass. The shared plan
  and integration order are in [the parallel plan](exam-optimizer-parallel-plan.md). Item 6
  (hosted PostgreSQL all-attempt ledger) remains a separate migration-bearing slice.
- **2026-11-23 — Reset-safe review sequences (ADR 0180).** Fixes F-01: after
  `Reset Cards… (Forget)`, the next review reused sequence 0 and hit the
  `(user_id, card_id, sequence)` unique index. The SQL review-log repository now allocates
  the per-card append order past the stored maximum, the response re-reads the persisted
  log, undo identifies the latest review by the highest sequence and restores
  `reps = post_reps - 1`, and full-history rescheduling replays only the current reset
  episode. No schema, migration, API, or frontend change. Record:
  [2026-11-23-reset-safe-review-sequences](slices/2026-11-23-reset-safe-review-sequences.md).
- **2026-11-23 — Sibling pin reconciliation (optimizer SLICE-14, `fsrs-full` 0.4.1).**
  App CI now pins optimizer `4dfc53c` (fuzz sensitivity preview plus optimizer ADR-0031)
  and `fsrs-full` `5e3910e` (0.4.1, injected `fuzz_draw`). The direct floor is
  `fsrs-full>=0.4.1,<0.5`, `apps/api/uv.lock` resolves 0.4.1, and both GitHub variables
  were moved together. No app code, API, OpenAPI, migration, or schema change. Record:
  [2026-11-23-sibling-pin-0-4-1](slices/2026-11-23-sibling-pin-0-4-1.md).
- **2026-11-23 — Explicit optimizer session (ADR 0179).** Added the `optimizer` session
  mode and item kind (migration `0052`, schema **50**). Starting with `optimizer: true` or
  an explicit plan builds today's plan queue after re-validating eligibility; stale,
  empty-day, non-actionable, and exhausted plans fall back to a normal session with a typed
  `optimizer_fallback`. The `ReviewService` commit hook enforces the plan's all-attempt cap
  (learning/relearning included) while preset claims keep running first, and a different
  study day raises `optimizer_session_expired`. Study Mode enables **Exam optimized** for a
  fresh actionable plan, resumes an active session, and reports fallbacks in the status bar.
  Verification: backend full suite (1261 passed, 7 skipped), migration round-trip,
  OpenAPI/client (55 tests), workbench typecheck/Vitest (1169), Study Mode E2E, and docs
  gates. Record:
  [2026-11-23-optimizer-session](slices/2026-11-23-optimizer-session.md).
- **2026-11-23 — Advisory exam-plan mode (ADR 0178).** The plan read now carries a
  re-validated `next_action` and today's `budget`, derived from current snapshot cards and
  review logs since plan creation. Stale/exhausted/no-plan states return a typed
  `advisory_reason` and fall back to the normal queue. No route, schema, session kind,
  review-path, or queue change; preset limits remain authoritative. Verification:
  `ci:backend` (1253 passed, 7 skipped), `ci:frontend`, exam-planner E2E, docs gates, and
  desktop smoke at schema 49. Record:
  [2026-11-23-advisory-mode](slices/2026-11-23-advisory-mode.md).
- **2026-11-23 — Advisory plan staleness (ADR 0177).** Each plan stores a stable app
  content fingerprint (cards, presets, settings, scope, flags, retention). `GET latest` and
  `GET by id` compare it with the current snapshot and return `stale`; the pane shows a
  banner. Replan or rolling replan refreshes it; nothing is automatic and no scheduling
  state changes. Verification: `ci:backend` (1251 passed, 7 skipped), `ci:frontend`, docs
  gates, and desktop smoke at schema 49. Record:
  [2026-11-23-plan-staleness](slices/2026-11-23-plan-staleness.md).
- **2026-11-23 — Manual rolling replan from real reviews (ADR 0176).** Added a
  `ProgressLedger` built from `review_logs` since plan creation and
  `POST /v1/exam-plans/{id}/rolling-replan`. It runs the optimizer's SLICE-10 rolling
  replan, maps the `FULLY_OPTIMIZED` result into the plan view, persists a new
  `optimizer = "rolling"` snapshot, and supersedes the previous row. The pane has a
  **Rolling replan** action. No automatic replan, queue, Study Mode, or live budget
  change. Verification: `ci:backend` (1251 passed, 7 skipped), `ci:frontend`, rolling E2E,
  docs gates, desktop smoke at schema 49; optimizer pin
  `d812ba8` (SLICE-10D, `replan_at`). Record:
  [2026-11-23-rolling-replan](slices/2026-11-23-rolling-replan.md).
- **2026-11-23 — Advisory exam plan store, API, and pane (ADR 0175).** Added the
  app-owned `exam_plans` snapshot table (migration `0051`, schema **49**), the
  `/v1/exam-plans` create/latest/get/replan API, and an **Exam planner** pane with greedy
  or Monte Carlo plans. A replan inserts a new row and marks the previous superseded; plans
  never change queues, allowances, `due`, or review logs. OpenAPI/client and the help topic
  are updated; full `.fsz` archives carry the plans, fresh restores strip them.
  Verification: `ci:backend` (1250 passed, 7 skipped), `ci:frontend`, migration round-trip,
  workbench/e2e, docs gates, and desktop smoke at schema 49. Record:
  [2026-11-23-advisory-exam-plan-store](slices/2026-11-23-advisory-exam-plan-store.md).
- **2026-11-23 — Read-only four-policy shadow comparison (ADR 0174).** Added
  `compare_for_user` over the same neutral snapshot and scenario, returning an app-owned
  `PolicyComparisonView`; no route, pane, persistence, or review-path change. Re-verified
  the adapter against the optimizer's four-policy/Monte Carlo landing and moved the CI pin
  to `33881b1e895c18214ce410c655209c5413acdb50`. Gate 3 smoke: all four policies and five
  comparisons on a synthetic library, with zero writes. Verification: `ci:backend`
  (1247 passed, 7 skipped), `ci:frontend`, desktop smoke at schema 48. Record:
  [2026-11-23-exam-optimizer-shadow-comparison](slices/2026-11-23-exam-optimizer-shadow-comparison.md).
- **2026-11-23 — Read-only fsrs-exam-optimizer adapter (ADR 0174).** Added the optimizer
  as an editable dependency behind `infrastructure/exam_optimizer/`: neutral snapshot from
  `cards`/`presets`/`user_settings`/`browser_cards`, scenario from the app calendar,
  `ScheduleResult` mapping, and a greedy plan. Gate 2 passes on a real SQLite library with
  zero writes. No API route, pane, plan store, or review-path change yet. Verification:
  `ci:backend` (1246 passed, 7 skipped), `ci:frontend`, Gate 2 (2), architecture gates (26),
  desktop smoke at schema 48, and isolated `cargo check`. Record:
  [2026-11-23-exam-optimizer-adapter](slices/2026-11-23-exam-optimizer-adapter.md).
- **2026-11-22 — Profiles panel (ADR 0173).** Home's **Profiles…** and the palette's
  **Manage profiles…** now open or focus a dockable **Profiles** panel in the middle pane
  instead of a floating window. The list and actions moved into a shared
  `ProfileManagerBody`; dialogs portal into the pane's document, and an active rename emits
  `profile.renamed` so the library label updates. No API or schema change. Verification:
  `ci:frontend`, docs/help gates. Record:
  [2026-11-22-profiles-panel](slices/2026-11-22-profiles-panel.md).
- **2026-11-22 — Retire exam_revision and the old exam planner (ADR 0172).** Removed the
  `exam_revision` dependency, backend planning module and `/v1/plans*` API, six `revision_*`
  tables (migration `0050`, schema **48**), Planner pane/help/layout support, and the
  plan-driven Study Mode state. RSD now always defaults to today + 30; Study Mode keeps a
  visible, disabled Exam option. The new `fsrs-exam-optimizer` is not yet a dependency; its
  read-only planner pane is the next slice. Verification: `ci:backend` (1243 passed,
  7 skipped), `ci:frontend`, migration round-trip, docs/help gates, and desktop smoke at
  schema 48; the gated PostgreSQL suite was not run because `TEST_POSTGRES_URL` is unset.
  Record: [2026-11-22-retire-exam-revision](slices/2026-11-22-retire-exam-revision.md).

## Previous program — program complete (Phase 7 delivered)

- **Status:** The workstream, E2E isolation, documentation, panel self-registration, and
  god-file program (Phases 0–7) is complete as of 2026-11-13. The final release gate passed:
  `ci:backend` (988 passed, 7 skipped), `ci:frontend` (47 client, 859 workbench, typecheck,
  build), migration round-trip, contract export/generate/typecheck with an empty diff, the
  four-worker E2E suite (281/281 in 10m 18s, no retries), the 4-test smoke subset, hosted
  auth E2E (1/1), Rust tests (21/21), `cargo check` (isolated target directory, because a
  running dev instance held `target/debug`), the frozen backend build, and desktop smoke at
  schema 42.
- **Deterministic review ordering and undo ties (2026-11-22):** every review-log reader —
  card and user lists, statistics, planning, and library and archive exports — now uses one
  order,
  `(review_time, sequence, log_id)`, through `fsrs_adapter/review_order.py`, and one-step
  undo decides "latest" from the card's per-card `sequence` instead of the clock. Two
  reviews of one card can share a review instant at the clock's granularity on Windows;
  previously that could make undo refuse the genuinely latest grade and made card history
  order unstable. Cursors resolve the boundary log's `sequence`, so same-instant pagination
  neither skips nor repeats a review, and an architecture test rejects a local order or
  sort that omits the rule. No schema, API, or migration change; existing libraries need no
  repair. Updated the domain invariant and the
  [one-step undo record](slices/2026-11-20-one-step-review-undo.md).
- **RSD — retention at a specific date (2026-11-22, delivered):** the inactive-by-default
  Browser column for predicted recall on a chosen study day and the date-first RSD filter
  row are implemented on `rsd-retention-at-specific-date`. RSD is a derived scope filter,
  deliberately outside the SQL search grammar: the same `{ query, rsd }` scope carries into
  counts, facet counts, search-scoped exports, and sessions, saved searches and pins store
  it, and a per-card cache keeps repeat work in milliseconds. Design is ADR 0170; evidence
  is in [the slice record](slices/2026-11-21-rsd-retention-at-specific-date.md) and the
  [RSD delivery plan](rsd-delivery-plan.md). Facet counts are scope-aware (query + RSD);
  with no query and no RSD they equal the library-wide totals. No design decisions remain
  open.
- **Browse filter row builder (2026-11-21):** the Browse toolbar's **Filter** button
  shows a docked row builder below the search fields. Rows combine with AND, each row has
  one Include/Exclude toggle, and one Include row is allowed per term (the picker marks a
  used term as already added). Deck/State/Note type hold visible multi-value chips.
  Ranges cover priority, retention, stability, difficulty, interval, reps, lapses, and
  postpones; last review and Due date accept relative days or absolute study dates. The row
  cap is 5–20 (default 10). Saved filters reuse saved searches, with Save filter, Load,
  Rename, and Delete in one manager. The rows write one canonical grammar group, so typed
  text, the pin, saved searches, and export scopes keep working; the sidebar preserves the
  group through facet clicks. ADR 0167; no schema or API change. Evidence is in the
  [slice record](slices/2026-11-21-browse-element-filter.md).
- **Exact tag filter (2026-11-21):** `tag:` now matches only the tag or child tags, not
  arbitrary substrings inside a longer tag name; `tag:*heart*` remains the wildcard broad
  search. Added `tagexact:` for exactly one tag and a Tag filter row with **Include child
  tags**. Python and SQL semantics are covered by the corpus/parity tests. ADR 0169; no
  schema or API change. Evidence is in the
  [slice record](slices/2026-11-21-exact-tag-filter.md).
- **Shared search fields (2026-11-21):** Browse and Quick Search now render one shared
  `shell/SearchFields` row: grammar input, meaning field with sparkle, Aa, Clear, and Help.
  Browse supplies Go, Live, Pin, and Filter through slots; Quick Search stays an
  always-live launcher with Enter-to-review and no filter/pin/saved-search controls. The
  fields stretch into the available toolbar width and wrap when narrow. ADR 0168; no
  backend or schema change. Evidence is in the
  [slice record](slices/2026-11-21-shared-search-fields.md).
- **Compact deck sidebar (2026-11-20):** the primary sidebar's default width drops from
  350px to 310px with a 6px left inset, and the Decks/Pinned tables cap the deck-name
  track at 160px and size their New/Learn/Due tracks to the header labels (28px, 30px,
  28px) through one shared `deckGridTemplate` helper instead of a flat 40px each. Count
  columns now hide at 285/255/215px as the sidebar narrows, and the saved layout width is
  untouched. Frontend only; no API, schema, or layout-version change.
- **Expanded theme gallery (2026-11-20):** Settings → Theme now offers 32 palettes in five
  groups: the original twelve plus ten dark and ten light variants adapted from popular
  editor and Obsidian themes (Catppuccin Macchiato/Frappé, Rosé Pine Moon/Dawn, Everforest
  Dark/Light, Kanagawa, Night Owl, Ayu Mirage/Light, Solarized Dark, GitHub Dark, Monokai,
  Atom One Light, Gruvbox Light, Nord Light, Quiet Light, Material Lighter, Blue Topaz, and
  Things). Every palette is solved to WCAG AA for text, accent text, status, semantic hues,
  button foregrounds, and the activity bar. Evidence is in the
  [slice record](slices/2026-11-20-expanded-theme-gallery.md).
- **Semantic index auto-maintenance (2026-11-20):** the workbench keeps the derived
  semantic index current while idle, writes through single saves, requires an explicit
  build for a 1,000-note backlog or a model change, and exposes one Browser dialog plus a
  status-bar chip. `status`/`index_batch` use hash-only reads; `index-notes` targets explicit
  notes with a post-embed re-check (ADR 0161). Evidence is in the
  [slice record](slices/2026-11-20-semantic-index-maintenance.md).
- **Capture shortcuts (2026-11-20):** Fast Add and the note editor convert
  `==answer|hint==` to native cloze markers and split `question::answer` (including a
  standalone `::` line) on paste and save, with guarded type switching, an Undo notice, and
  two profile-local toggles in Settings → Study (ADR 0163). Fast Add shows a one-line tip
  and a `?`; the note editor has the same `?` beside its field status line. Evidence is in
  the [slice record](slices/2026-11-20-capture-shortcuts.md).
- **Help coverage P0 — Review, Decks, Session history (2026-11-20):** new **Review**,
  **Decks**, and **Session history** help topics, with in-context `?` entries in the Review
  panel and Card actions menu, the Decks sidebar and deck actions menu, and Session
  History.
- **Help coverage P1 — Fast Add, Planner, Statistics (2026-11-20):** a dedicated **Fast
  Add** topic (its header `?` now opens it and links to capture shortcuts), plus **Exam
  planner** and **Statistics** topics with header entries.
- **Help coverage P2 — Settings and Profiles (2026-11-20):** a **Settings** index with a
  header `?` and category entries, section links to the owning topics, and the missing
  **Profiles** entry in Settings, the Profiles window, and the startup picker.
- **Help coverage P3 — secondary surfaces (2026-11-20):** in-context help for Quick Search,
  Deck options, Weighted review, Deck summary, Related notes, the AI Inbox, Image
  Occlusion, and the Export menu.
- **One-step review undo (2026-11-20):** the reviewer's Card tab offers **Undo grade** for
  its latest grade. The server restores the exact pre-review card from the log's before-state
  plus an internal `review_undo_snapshots` row, returns the session item to `planned`
  (reopening an auto-completed set), resets the multiple-choice presentation, reverses an
  automatic leech action, and deletes the review so it leaves history, statistics, the
  optimizer, exports, and the daily allowance. Stream, active, and paused reviews are
  eligible; a manually ended set, a newer session, or a newer review refuses. Schema 46
  (ADR 0164). Evidence is
  in the [slice record](slices/2026-11-20-one-step-review-undo.md).
- **Serial suite:** a one-worker full run passed 277/281 in 33m 24s. The four failures all
  pass in isolation and at four workers: one Browse focus assertion whose snapshot showed a
  lost search state, one transient `ECONNREFUSED` to a worker API, and two media tests that
  hit long-run page-setup/test timeouts. The worker fixture now keeps each API's output in
  `test-results/worker-api-<worker>-<port>.log` for the next occurrence. The four-worker
  gate remains the release criterion.
- **Auth spec:** `e2e-auth/auth.spec.ts` was stale (it used the former "Library" activity
  and an ambiguous "Hosted library" text); it now opens the Note Editor shortcut and scopes
  the badge to the banner.
- **Release environment (2026-11-13):** the NSIS installer was rebuilt
  (44.59 MiB, SHA-256 `f052566a…`), clean-installed, launched twice, force-killed, and
  uninstalled; the packaged WebView2 drill passed (snapshot restore removed the later note
  and produced a `Before restore` backup; a corrupted restore failed, offered `Reload app`,
  and kept the library). App data was backed up and restored byte-identically. The first
  real `ci.yml` runs are green (SQLite, PostgreSQL, Frontend) after updating the stale
  `FSRS_FULL_REF` to `6c2670a` (fsrs-full 0.3.0) and fixing the platform-dependent `..\\evil`
  FSZC fixture. The dispatched Ubuntu E2E workflow passed: local mode 280 passed plus one
  timing flake that passed on retry (`browse-interaction.spec.ts:722`), and hosted auth
  1/1. Details:
  [Release environment verification](slices/2026-11-13-release-environment-verification.md).
- **Program report:** the workflow status, problems and diagnoses, plan, results,
  benchmarks, hardware scaling, and a reusable ten-step playbook are collected in
  [Parallel delivery program report](parallel-delivery-program-report.md).
- **GPU embedding (2026-11-13):** local semantic retrieval selects a GPU ONNX execution
  provider when one is available and falls back to CPU automatically; the Windows desktop
  backend ships `onnxruntime-windowsml` (ADR 0143). Evidence is in the
  [slice record](slices/2026-11-13-gpu-embedding.md).
- **Adaptive embedding policy (2026-11-14):** the first indexing run measures CPU vs GPU
  once per hardware fingerprint; queries and indexing route to the measured-fastest
  provider, with CPU defaults for queries and GPU for indexing when available. The result
  is cached beside the model and re-measured after RAM/storage/CPU/GPU upgrades (ADR 0145).
  Evidence is in the
  [slice record](slices/2026-11-14-adaptive-embedding-policy.md).
- **Profile lifecycle (2026-11-17):** deleting, erasing, or forgetting the last desktop
  profile now creates and opens a new empty Default instead of dead-ending the picker; the
  registry stays `profiles.json`, and switching still restarts the backend and reloads the
  workbench (ADR 0150). Evidence is in the
  [slice record](slices/2026-11-17-last-profile-lifecycle.md).
- **Profile action modals (2026-11-20):** switch, create, rename, password set/change/
  remove, delete, erase, and remove-missing-folder now use one shared floating dialog
  across the Profiles window, picker, Settings, and lock screen. Escape/backdrop cancel,
  busy blocks dismissal, and validation stays inside the dialog. Evidence is in the
  [slice record](slices/2026-11-20-profile-modal-dialogs.md).
- **Profile list order (2026-11-20):** the current profile stays first and the rest sort
  case-insensitively A–Z (numeric-aware), so switching no longer reshuffles the list.
  Evidence is in the [slice record](slices/2026-11-20-profile-sort-order.md).
- **Full collection archive (2026-11-17):** Slice 31 adds a media-inclusive,
  section-based `.fsz` archive with full and fresh modes, restore/merge import, streamed
  saving, and progress/cancel (ADR 0151), plus an editable media description in companion
  schema 6. Evidence is in the
  [slice record](slices/2026-11-17-full-collection-export.md).
- **Q&A delimited import/export (2026-11-18):** CSV/TSV is now the one-note-type Q&A
  interchange format with an advisory `#key:value` header block, header hints, a drag/drop
  or dropdown mapping preview for fields plus GUID/tags/priority/retention, deck and
  collection scopes, and deck-path creation. Notes JSON and the full-metadata CSV were
  retired from the UI here and removed by ADR 0154 below. Evidence is in the
  [slice record](slices/2026-11-18-qa-delimited-import-export.md); ADR 0153 amends
  0011, 0052, 0054, 0055, 0125, and 0151.
- **Legacy transfer formats removed (2026-11-18):** Notes JSON and full-metadata CSV are
  gone from the API, client, and workbench menus; old Notes JSON files get `422
  notes_json_retired`, the CSV `"full"` format is 422, and the legacy CSV GET is 405. Q&A
  CSV is the default, and the AI record workflow uses scoped Library JSON. Evidence is in
  the [slice record](slices/2026-11-18-retire-notes-json-and-full-metadata-csv.md);
  ADR 0154 supersedes the ADR 0153 compatibility clauses.
- **Content Recycle Bin (2026-11-18):** Slice 32 adds a separate Recycle Bin activity for
  deleted notes and cards, exact batch restore, blocked-restore reasons, and a confirmed
  permanent delete that erases review history (schema 45, ADR 0152). Evidence is in the
  [slice record](slices/2026-11-18-content-recycle-bin.md).
- **Deck archive (2026-11-18):** a `.fszd` is the section archive scoped to a deck subtree
  or note set, with full/fresh modes, media, auto/restore/merge import, progress/cancel,
  and independent split parts plus a `.fszd-set.json` manifest (ADR 0155). The Transfer
  panel has deck export/import blocks, and `scripts/split_fszd.py` produces verified parts.
  Whole-collection `.fsz` splitting remains a documented TODO. Evidence is in the
  [slice record](slices/2026-11-18-deck-archive.md).
- **Front-matter rules:** values are JSON-quoted flat YAML. ADR status and date come from
  the existing metadata (the date may be embedded in the Status line); other documents use
  their recognized status word or `Active`; help topics and undated documents use
  2026-11-13. Summaries are the first substantive prose paragraph, stripped of Markdown and
  capped at 160 characters. Line endings are preserved per file.
- **Delivery records:** a delivered slice adds
  `docs/tasks/slices/YYYY-MM-DD-<slug>.md` with front matter (`title`, `summary`, `status`,
  `date`, optional `adrs` and `schema`). Records are append-only; the delivered log is
  generated from them. `pnpm docs:check` is current.
- **Transfer redesign (delivered 2026-11-19):** one Import/Export surface, a shared
  positional CSV engine for mixed note types, in-memory import reports with a full log and
  Show in Browser, notes/cards table exports, UWorld `.fszc` v2 with app export, and `partNN`
  split sets with atomic set import (ADRs 0156, 0157). Slices 0–11 are delivered on branch
  `transfer-redesign`; slice 12 adds the documentation and the release verification. Evidence
  is in [the slice record](slices/2026-11-19-transfer-redesign.md) and the separately committed
  slice records listed there.
- **Browse whole-match selection (2026-11-20):** when a result spans pages, **Select all N
  matching** resolves the whole set through the existing paged endpoint (200 per request,
  capped at 2,000 rows) and actions apply to it while the table keeps one page; row-scoped
  actions are disabled, page sizes stay 50/100/200, and the help's stale "100 per page"
  statement is corrected (ADR 0158). Evidence is in
  [the slice record](slices/2026-11-20-browse-match-selection.md).
- **Browse sidebar single-scroll accordion and full tag tree (2026-11-20):** the Browse
  filter sidebar is a single-scroll accordion with natural-height sections, sticky
  headers, remembered collapse, all-collapsed support, Collapse All / Expand All in the
  View menu and above the filter box, and a header reset icon; the Tags tree reaches the
  whole collection with no 300-tag cap, backed by an indexed tree builder and memoized
  rows. The Decks sidebar keeps its resizable stack and also offers Collapse All / Expand
  All (ADR 0159). Evidence is in
  [the slice record](slices/2026-11-20-browse-sidebar-stack.md).
- **Tab/Pipe delimited transfer grammar (2026-11-20):** delimited fields are Tab or Pipe
  only; tag lists always use commas, with RFC-4180-style quoting for a tag that contains a
  comma or quote; one shared codec covers the editor, Fast Add, media tags, suggestions,
  Browse dialogs, and transfer. The tag-separator option is removed, Tab exports are `.tsv`,
  and Pipe exports are `.txt` (ADR 0160). Evidence is in
  [the slice record](slices/2026-11-20-delimited-transfer-grammar.md).
- **Browser identity columns (2026-11-20):** the Browser row payload now carries the
  note's stable `guid` (joined from `notes`; no schema migration), and the right-click
  header chooser offers **Note GUID** and **Card ID**, both unchecked and display-only.
  Card info and the row menu copy either value, with clipboard writes routed through the
  owning window so detached popouts work (ADR 0162).
- **Browser Change Note Type (2026-11-20):** the row menu and Notes → **Change Note
  Type…** convert every selected note to one target type. The dialog shows the selected
  source types, per-type counts, the positional mapping, dropped values, and the
  Image Occlusion/Multiple Choice restrictions shared with the Notes editor; it sends one
  `PATCH /v1/notes/{id}` per note with bounded concurrency and refreshes the table and
  sidebar. A new `noteTypes.changed` event also refreshes the Browse Note Types section
  after Note Types panel clone/rename/import/delete/restore/save (ADR 0165). Right-clicking
  a whole-match selection now keeps it, so every bulk row-menu action applies to all
  matching rows; the Cards menu's Reschedule also works on a whole-match selection because
  each row carries its due state.
- **Next:** review-log storage compaction (slices 22–24, ADR 0142). Declare owned paths in
  [Ownership](ownership.md) and run the scoped checks, not the full baseline.
- **Resume:**

  ```powershell
  cd apps/api
  uv run pytest tests/architecture -q
  cd ../..
  pnpm docs:check
  git status --short
  ```

  Read this section, `docs/tasks/ownership.md`, and the delivered slice records under
  `docs/tasks/slices/` for the redesign evidence.
- **Working tree:** the transfer redesign is committed on `transfer-redesign`; the
  whole-match selection, the Browse sidebar stack/full tree, and the Tab/Pipe delimited
  grammar slices are in the working tree. No merge, tag, or push was made.

## Delivery log

Historical delivery entries follow. New records are in
[Delivered Slice Log](delivered-log.md); add a file under `slices/`.

- **Status:** All v1 slices (0–19) are complete: v1 slices (0–9), desktop packaging
  (10), hosted identity (11), library safety (12), review stream (13), note-type integrity
  and field-based Multiple Choice (14), sets/reconciled sessions (15), the Anki-style
  importer (16), note identity/versioning (17), the export layer (18), and scoped export
  levels (19). PostgreSQL, email/password accounts with expiring tokens, an unsigned Windows
  installer, automatic local backups, and the gated PostgreSQL suite are implemented.
- **Delivered — refinement (2026-11-24, Added date filter row — ADR 0201, no schema
  change):** the Browse filter strip gains an **Added** row with a relative last-N-days
  mode (`1` = today) and an absolute start/end study-date mode, serialized as `added:N` or
  `prop:added_day>=…` / `<=…`; the Python evaluator and SQL compiler compare the note's
  added study day and share the existing `created_at` index. `added:N`, `edited:N`, and
  `rated:N` now count today as day one. Saved filters, pins, and export scopes keep
  working. Traceability:
  `decisions/0201-*`, `modules/content/search.py`,
  `infrastructure/content/search_sql.py`, `panels/browse/{elementFilter.ts,
  BrowseFilterStrip.tsx}`, `tests/{elementFilter.test.ts,browse-element-filter.spec.ts}`,
  and the backend unit/parity/corpus suites. Evidence: focused backend suites pass (39);
  workbench 1259 tests, typecheck, build, and the Added-date E2E pass. The OpenAPI snapshot
  test remains red from the in-progress importance-tier migration (0057) in the working
  tree, not from this slice.
- **Delivered — fix (2026-11-25, Added and Edited study-day columns — ADR 0202, no schema
  change):** `BrowserRowOut` now exposes `created_day`/`updated_day`, and the Browse Added
  and Edited cells and card facts render those study days instead of the viewer-local
  timestamp. A card created at 04:55 UTC now shows Nov 24 under a UTC study calendar, so
  the `22–23` / `23–24` filters agree with the cell. The OpenAPI snapshot and generated
  client gain the additive fields; the UI keeps a timestamp fallback for older responses.
- **Delivered — refinement (2026-11-14, FSZC per-record import progress and cancel —
  ADR 0148, no schema change):** the Specialized import now shows a progress box beside the
  Import button: a dotted bar, `n / N` records, the percentage at the bar's end, the current
  record (`question_id` or a stripped first field), a rolling records-per-second rate and
  ETA, and a Cancel button. The client sends a per-part `progress_id` with the existing
  multipart import; an in-process, user-scoped registry is updated from callbacks in
  `import_container`/`import_notes` (reading, media, notes, done/cancelled/failed), and the
  panel polls `GET /v1/import/fszc/progress/{id}` every 250 ms. `n` counts every record
  handled, including records skipped before the note engine, so it ends at the inspected
  total; finished parts contribute their counts for a set. Cancel is cooperative: the note
  engine checks between rows and media between assets, committed chunks and stored media
  stay, and `ImportReportOut.cancelled` marks the partial report. No new schema or job
  queue. Traceability: `decisions/0148-*`,
  `modules/import_export/{progress,notes,fszc,service,schemas,api,errors}.py`,
  `shared/errors.py`, `composition.py`,
  `packages/api-client/src/{client,generated/schema}.ts`,
  `panels/transfer/{SpecializedImport,fszcProgress,fszcImport}.*`,
  `TransferPanel.module.css`, `e2e/transfer-fszc{,-set}.spec.ts`,
  `tests/unit/import_export/test_progress_registry.py`,
  `tests/integration/transfer/test_fszc_progress.py`,
  `tests/fszcProgress.test.ts`; docs `help/transfer.md`, `architecture/workbench.md`,
  `testing.md`, `CLAUDE.md`. Evidence (2026-11-14): `pnpm ci:backend` passes **1034**
  with 7 PostgreSQL tests skipped (ruff and strict mypy clean); `pnpm ci:frontend` passes
  (client 47, workbench 887 across 114 files, both typechecks, Vite build);
  `e2e/transfer-fszc*.spec.ts` passes 4/4 on isolated ports 8326/5326 (two worker
  temp-directory teardown EPERMs on Windows did not fail a test); the progress unit and
  integration suites, the OpenAPI snapshot, and the documentation test pass.
- **Delivered — refinement (2026-11-13, E2E worker isolation and suite split — ADR 0139, no
  schema or API change):** Playwright now starts one API process and one temporary library
  per worker (`apps/workbench/e2e/fixtures/workerApi.ts`), with a free port, Alembic,
  uvicorn, CORS for the Vite origin, and process-tree teardown. The browser receives the
  worker URL through a DEV-only loopback override in `src/platform/browser.ts`, injected
  before the app loads; the production bundle contains no `__FSRS_API_BASE__` reference.
  Every test gets a fresh API request context against its worker, and the fixture resets the
  Browser editor setting and active sessions before each test. All 39 specs import `test`
  from `e2e/fixtures/test.ts`; 328 `${API}` interpolations, leftover `/api` paths, and
  `page.request` calls were removed. The note-type specs clone their own Basic and Multiple
  Choice types. `shell.spec.ts` and `browse.spec.ts` were split into 17 topic files; the suite
  remains 281 tests across 54 files, with a tagged `@smoke` subset. The main config uses
  `fullyParallel`, one API per worker, local workers `"50%"`, CI workers 4, and CI retries 1.
  Evidence: the four-worker full suite passes **281/281 in 8m41s** and the serial gate passes
  **281/281 in 24m40s** (about 2.8× faster at four workers); typecheck, build, the
  browser-backend unit tests, and the documentation test pass. Traceability:
  ADR 0139 → `e2e/fixtures/{workerApi,test}.ts`, `playwright.config.ts`,
  `src/platform/browser.ts`, `tests/browserBackend.test.ts`, the split `e2e/*.spec.ts` files,
  `docs/testing.md`. The hosted auth suite and desktop packaging are unchanged.
- **Delivered — refinement (2026-11-13, Uworld Qbank exporter spec, FSZC source fill, and
  long nested tags — ADRs 0136–0137, schema 42):** the exporter documentation now specifies
  the active custom **Uworld Qbank** type (key `uworld_qbank_1ba5608f`) and all 21 fields,
  including the choice letters, `stem_media`/`explanation_media`, `question_id`, and
  `source`; the old hidden “Uworld Tests” type is retired. `docs/help/transfer.md`, the
  exporter `index.html`, and a new machine-readable `fields.json` carry the table, the
  manifest `source`, the 21-field sample, and the 512/1,000/64 KiB tag caps. The sample
  generator and fixture use the Qbank record. The Specialized import accepts an optional
  manifest `source` and a source option prefilled from it or the last source; it fills only
  empty `source` fields, keeps per-record and existing values, and offers an off-by-default
  Replace existing source values toggle. The record passes only supplied fields to the
  import engine, so an omitted optional field preserves the existing value on Update while
  an explicit empty string clears it. Missing sources do not block import: the report counts
  `source_filled`/`source_replaced`/`source_kept`/`source_missing`, warns, and the preview
  suggests a batch tag. Note tags now allow 512 characters per tag, 1,000 tags per note, and
  64 KiB total, with `::` nesting; migration `0044_long_note_tags` widens `tags.name` to
  `String(512)` and `tags.name_fold` to `Text`, bringing the main schema to **42**.
  Traceability: ADRs 0136/0137 →
  `modules/content/{note_tags,service,models}.py`,
  `infrastructure/content/{models,repositories}.py`,
  `modules/import_export/{fszc,notes,schemas,api,service}.py`,
  `modules/assistant/service.py`, `migrations/versions/0044_long_note_tags.py`,
  `infrastructure/database/schema.py`,
  `apps/workbench/src/panels/transfer/{SpecializedImport,fszcSet,transferSources}.*`,
  `apps/workbench/src/shell/fastAdd/{fastAdd,FastAddDialog}.tsx`,
  `packages/api-client/src/{client,generated/schema}.ts`,
  `scripts/make_fszc_sample.py`,
  `tests/integration/content/test_note_tag_limits.py`,
  `tests/integration/transfer/test_fszc_source.py`,
  `tests/{transferSources,fszcSet,fastAdd}.test.ts`,
  `e2e/transfer-fszc.spec.ts`; exporter
  `D:\claude_germansp\wscrap_editor\uworld-fsrs-cards-export\{index.html,fields.json,make_fszc_sample.py,uworld-sample.fszc}`;
  docs `help/{transfer,note-editor}.md`,
  `architecture/{database,domain-model,assistant}.md`, `testing.md`, `CLAUDE.md`.
  Evidence (2026-11-13): `pnpm ci:backend` passes **972** with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean); `tests/integration/test_migrations.py` passes the
  upgrade/downgrade/upgrade round-trip; `pnpm ci:frontend` passes (client 47 tests, workbench
  844 tests across 107 files, both typechecks, Vite build); `e2e/transfer-fszc.spec.ts`,
  `e2e/transfer-fszc-set.spec.ts`, and the Fast Add/suggestion focused specs pass **22/22**
  on isolated ports 8326/5326; the documentation and OpenAPI snapshot tests pass 6/6. The
  gated PostgreSQL suite, desktop packaging/smoke, and the full E2E suite were not run.
- **Delivered — refinement (2026-11-12, standalone note type export/import — ADR 0134, no
  schema change):** the Note Types panel ☰ menu gains **Export…** and **Import…**. Export
  writes the selected type, including a built-in's effective profile name and options, as
  one ID-free `.fsznt` JSON document. The suggested name is
  `YYYYMMDD_<note type>_<profile>.fsznt` (for example
  `20261112_Uworld Qbank_Default.fsznt`); the desktop app and Chromium browsers prompt for
  the folder and name, while other browsers use their download flow. After saving, the
  status line reports the folder on the desktop and the saved file name elsewhere. The
  document carries every field and field setting, every
  template and render document (front/back, CSS, gating, typed answer, Cloze/Image
  Occlusion bindings, Multiple Choice markers), the sort field, LaTeX header/footer,
  dvisvgm, multi-answer, and Fast Add. Import inspects the file, previews its name, fields,
  card types, options, warnings, and errors, and always creates a new custom type; a taken
  name gets `(imported)` / `(imported 2)`. The routes are
  `GET /v1/export/note-type`, `POST /v1/import/note-type/inspect`, and
  `POST /v1/import/note-type`; a semantic definition error returns `can_import=false` in
  the preview, an oversize file returns 413 `note_type_file_too_large`, and a newer
  `format_version` returns 422. No notes, cards, media, decks, or review history travel.
  Main schema stays 41 and the media companion stays 5.
  Traceability: `modules/content/note_type_definition.py`,
  `modules/content/service.py` (`validate_note_type_definition`,
  `create_note_type_from_definition`), `modules/import_export/note_type.py`,
  `modules/import_export/{service,schemas,api,errors}.py`,
  `packages/api-client/src/{client,generated/schema}.ts`,
  `apps/workbench/src/shell/safeFileBase.ts`,
  `apps/workbench/src/panels/noteTypes/{NoteTypesPanel,noteTypeTransfer}.tsx`,
  `tests/unit/import_export/test_note_type.py`,
  `tests/integration/transfer/test_note_type_transfer.py`,
  `apps/workbench/tests/noteTypeTransfer.test.ts`,
  `apps/workbench/e2e/note-type-transfer.spec.ts`; docs
  `decisions/{README.md,0134-*}`, `help/{note-types,transfer}.md`,
  `testing.md`, `architecture/{domain-model,database,workbench}.md`, `CLAUDE.md`.
  Evidence (2026-11-13): `pnpm ci:backend` passes **988** with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean); the focused note type unit/integration, documentation, and
  OpenAPI snapshot tests pass 39; `pnpm ci:frontend` passes (client 47 tests, workbench
  **860** tests across 111 files, both typechecks, Vite build); the focused
  `e2e/note-type-transfer.spec.ts` and `e2e/note-types-panel.spec.ts` run passes **6/6** on
  isolated ports; the desktop shell's `save_text_file` command passes `cargo check` in an
  isolated target directory (the shared target was held by a running dev instance).
- **Delivered — refinement (2026-11-12, FSZC multi-volume sets — ADR 0132, no schema
  change):** a `.fszc` that is too large for one 4 GB file can now be delivered as
  `fs01.fszc`, `fs02.fszc`, … plus a `<base>.fszc-set.json` manifest. Each part is a normal
  container; the importer is unchanged. Media is stored and only JSON is deflated. Backend
  caps rise to 4,000,000,000 bytes archive / 6 GiB uncompressed per part;
  `scripts/split_fszc.py` validates the source, packs records with their referenced media,
  writes deterministic stored parts, verifies CRCs/SHA-256/size, and writes the set
  manifest. The Transfer panel detects the manifest, blocks missing/renamed/duplicate/
  size-mismatched parts, inspects every part, shows a set summary and per-part table, and
  imports the parts as one aggregate; without a manifest the existing independent-container
  behavior is preserved. Traceability: `scripts/{split_fszc,make_fszc_set_sample}.py`,
  `modules/import_export/{fszc,errors}.py`,
  `apps/workbench/src/panels/transfer/{fszcSet.ts,SpecializedImport.tsx}`,
  `tests/unit/import_export/{test_fszc,test_fszc_splitter}.py`,
  `tests/integration/transfer/test_fszc_set_import.py`,
  `apps/workbench/tests/fszcSet.test.ts`,
  `apps/workbench/e2e/{transfer-fszc,transfer-fszc-set}.spec.ts`; docs
  `decisions/{README.md,0132-*}`, `help/transfer.md`,
  `architecture/{database,workbench}.md`, `testing.md`, `CLAUDE.md`, `deploy/README.md`.
  Evidence (2026-11-12): `pnpm ci:backend` passes **888** with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean); `pnpm ci:frontend` passes (client 46 tests, workbench 790
  tests across 103 files, both typechecks, Vite build); `test_fszc_splitter.py` (12 tests)
  and `test_fszc_set_import.py` pass; the committed set fixture is deterministic across
  regenerations; `e2e/transfer-fszc.spec.ts` and `e2e/transfer-fszc-set.spec.ts` pass
  **4/4**; the documentation and OpenAPI snapshot tests pass. The OpenAPI snapshot was
  refreshed for the concurrently landed tag-suggestion query settings (client regenerated);
  this slice adds no schema or contract change.
- **Delivered — refinement (2026-11-12, media tag suggestion settings — ADR 0131):** the
  single-image Media Library tag dialog now has profile-local advanced controls under
  Settings → Assistant & automation: show/hide suggestions; maximum chips (4–12, default
  8); local semantic matching on/off; semantic similarity threshold (0–100%, default 30%);
  semantic-only cap (0–5, default 2); context notes (1–10, default 5); and reset. Disabled
  suggestions skip the request and the Suggested row; semantic-off/limit-zero skip the
  retrieval query and return lexical evidence. The precedence tiers, semantic share/support
  floors, and popularity tie-break remain fixed. The endpoint accepts validated
  `limit`, `semantic`, `semantic_min_score`, `semantic_limit`, and `note_limit` parameters;
  defaults reproduce prior behavior. No schema change (main 41, companion 5).
  Traceability: ADR 0131 → `tagSuggestions/tagSuggestionPreferences.ts`,
  `panels/settings/{SettingsPanel,MediaTagSuggestionSettingsSection}.tsx`,
  `panels/media/{MediaTagsDialog,useMediaTagSuggestions}.tsx`,
  `modules/media/{models,tag_suggestions,tag_evidence,api,schemas}.py`,
  `infrastructure/retrieval/media_tag_suggestions.py`,
  `packages/api-client/src/{client,generated/schema}.ts`,
  `tests/unit/media/{test_tag_evidence,test_media_tag_options}.py`,
  `tests/integration/media/test_media_tag_suggestions.py`,
  `tests/integration/media/test_media_api.py`,
  `apps/workbench/tests/tagSuggestionPreferences.test.ts`,
  `e2e/{suggestion-settings,media-maintenance}.spec.ts`; docs
  `decisions/{README.md,0131-*}`, `help/media.md`, `architecture/workbench.md`,
  `testing.md`, `PROJECT_BRIEF.md`, `docs/README.md`, `CLAUDE.md`. Evidence (2026-11-12):
  `pnpm ci:backend` passes 871 with 7 PostgreSQL tests skipped (ruff and strict mypy
  clean); the additional option-clamp and note-limit tests pass in the focused run.
  `pnpm ci:frontend` passes (client 46 tests, workbench 779 tests across 102 files, both
  typechecks, Vite build); `e2e/suggestion-settings.spec.ts` 4/4 and
  `e2e/media-maintenance.spec.ts` 4/4 pass on isolated ports; the OpenAPI snapshot and
  documentation tests pass 6/6. `pnpm desktop:backend:build` succeeds and
  `pnpm desktop:smoke` reports main schema 41 after updating the smoke mirror from 40.
  The gated PostgreSQL suite and installer/WebView2 drill were not rerun.
- **Delivered — refinement (2026-11-12, media tag suggestions — ADR 0130):** the
  single-image `MediaTagsDialog` now shows a **Suggested** row of existing active media tags
  above the flat vocabulary. Suggestions are tiered, not averaged: image title/alt/link,
  then note tags and nearby note text, then tags on other images used by the same live notes,
  then optional semantic neighbours from the existing local note index. Semantic-only chips
  are capped at two and popularity is only a tie-break, so explicit evidence cannot be
  displaced. The semantic adapter reuses `RetrievalService.search`, excludes the current
  image and context-note media, and maps related media ids back to the media module's own
  tag vocabulary; a missing model or thin index leaves lexical/co-occurrence suggestions
  intact. `GET /v1/media/{id}/tag-suggestions` is read-only, user-scoped, active-only, and
  returns `{items, mode, indexed, total, coverage}`. No schema change (main 41, companion 5).
  Traceability: ADR 0130 →
  `shared/media_references.py`, `modules/content/{ports,media_usage}.py`,
  `modules/media/{ports,models,tag_evidence,tag_suggestions,api,schemas}.py`,
  `infrastructure/retrieval/media_tag_suggestions.py`, `composition.py`,
  `packages/api-client/src/{client,generated/schema}.ts`,
  `panels/media/{MediaTagsDialog,mediaTags,useMediaTagSuggestions,MediaPanel.module.css}.*`,
  `tests/unit/media/{test_media_references,test_tag_evidence}.py`,
  `tests/unit/retrieval/test_media_tag_suggestions.py`,
  `tests/integration/media/{test_media_service,test_media_tag_suggestions,test_media_api}.py`,
  `apps/workbench/tests/mediaTags.test.ts`, `e2e/media-maintenance.spec.ts`; docs
  `decisions/{README.md,0130-*}`, `help/media.md`, `architecture/{workbench,database}.md`,
  `testing.md`, `PROJECT_BRIEF.md`, `docs/README.md`, `CLAUDE.md`. Evidence (2026-11-12):
  `pnpm ci:backend` passes 867 with 7 PostgreSQL tests skipped (ruff and strict mypy clean);
  `pnpm ci:frontend` passes (client 46 tests, workbench 777 tests across 102 files, both
  typechecks, Vite build); `e2e/media-maintenance.spec.ts` passes 4/4 on isolated ports
  8330/5330; the OpenAPI snapshot and documentation tests pass 6/6. The gated PostgreSQL
  suite and desktop packaging/smoke were not rerun.
- **Delivered — refinement (2026-11-12, optional Next card gate):** Settings → Study →
  **Next card** (`fsrs-cards.review.next-card.v1`, default off) keeps each newly shown
  card's front hidden behind a centered **Next card** button after Study Now, after a
  rating, and after any action that advances the queue. The setting is available only in
  Settings; at the owner's request the Review header carries no gate control. Space/Enter
  open the card, so the existing Space → Show answer → Good rhythm gains one press. While
  gated, the front, choices, typed-answer input, and occlusion image are absent from the
  DOM; the flag button and card-actions menu stay available. The per-card timer and
  question-side auto advance start when the card opens (`duration_ms` excludes the ready
  wait), recognition presentations are served only after the card opens, and closing the
  floating Deck Options window returns to the gate. A change applies to an open Review
  panel through the module subscription: turning it on hides the current front immediately
  unless the answer is already showing, and turning it off opens the current card. While
  gated, the Stats/Preview pane keeps describing the card that just left the screen —
  refreshed after a rating, including the new review — and switches to the next card only
  when Next card is pressed.
  Traceability:
  `apps/workbench/src/shell/reviewPreferences.ts`,
  `panels/settings/ReviewNextCardSettingsSection.tsx`, `panels/settings/SettingsPanel.tsx`,
  `panels/review/ReviewPanel.tsx` (+ `.module.css`), `tests/reviewPreferences.test.ts`,
  `e2e/review-next-card.spec.ts`, `architecture/workbench.md`, `testing.md`. Preference
  only: no API, schema, migration, layout, or scheduler change.
  Evidence (2026-11-12): `pnpm workbench:typecheck`, 779 Vitest tests (102 files,
  including the six new preference tests), and `pnpm workbench:build` pass; the
  documentation test passes. `e2e/review-next-card.spec.ts` passes 9/9, including a
  split-pane Settings change that hides and restores an already-open Review pane, a
  Stream/Study-Now review that re-gates after a rating, and a Stats pane that keeps the
  graded card's refreshed history until Next; the preference-gate spec passed 6/6
  inside the full local suite and 12/12 under `--repeat-each=2`. **Audit (2026-11-12):** the
  dev server and built bundle both served the feature, and the running desktop app's
  profile storage contained no `review.next-card.v1` key, so the gate had never been
  enabled; the immediate-hide rule makes a Settings change visibly effective while a card
  is open. The full local Playwright run (267 passed
  / 3 failed, 23.1 min) passed every review, session, import, Multiple Choice,
  image-occlusion, and deck-options spec, including the new one; the three failures are
  outside this change — two in the concurrently edited media area (Fast Add image upload
  and the media-editor image link) and the known `shell.spec` organize-drag flake, with the
  run logging SQLite lock errors. The full run preceded a final gate-only focus tweak
  (focus moves to Next when a card advances behind the gate); that path is covered by the
  repeated focused spec. No backend test was re-run because nothing outside the workbench
  changed.
- **Delivered — refinement (2026-11-12, video and audio media — ADR 0129, media companion
  schema 5):** the media store now accepts MP4 video up to 250 MB and MP3, WAV, M4A, AAC,
  OGG, and FLAC audio up to 80 MB beside PNG/JPEG/WebP images (10 MB). A pure-Python probe
  canonicalizes the declared type by signature and extracts dimensions and a best-effort
  duration; audio rows keep NULL dimensions and every row gains nullable `duration_ms`.
  Versions 2–4 rebuild in place to add nullable dimensions, `duration_ms`, and the ten-type
  MIME check; PostgreSQL drops NOT NULL and replaces the checks. `![alt](media:<uuid>)`
  renders an image, a controlled video player, or a controlled audio player with no
  autoplay; `[text](media:<uuid>)` opens the same element in the floating viewer, and the
  Review keydown guard ignores focused players. The Media Library's Audio/Video tabs filter
  normally, video rows show a first-frame poster, audio rows use the icon, and list/details
  show duration. The editor, paste/drop, Fast Add, and the link picker accept every type;
  Image Occlusion stays image-only; `.fszc` carries image/video/audio assets with 1 GiB
  archive and 4 GiB uncompressed limits. Traceability:
  `modules/media/{probe,service,api,schemas,models,query}.py`,
  `infrastructure/media/{models,store,blobs,repositories}.py`,
  `infrastructure/backup/media.py`, `modules/import_export/fszc.py`,
  `apps/workbench/src/media/{editorMedia,MediaContext,useMediaAsset,MediaEmbed,MediaThumbnail,videoThumbnail}.tsx`,
  `noteTypes/CardMarkdown.tsx`, `panels/review/ReviewPanel.tsx`,
  `panels/media/*`, `noteEditor/{NoteEditor,MediaPickerDialog,ImageOcclusionEditor}.tsx`,
  `shell/fastAdd/FastAddDialog.tsx`, `e2e/media.spec.ts`; docs `decisions/0129-*`,
  `architecture/{database,domain-model,workbench,overview}.md`,
  `help/{media,note-editor,transfer}.md`, `product/PROJECT_BRIEF.md`, `deploy/README.md`.
  Evidence (2026-11-12): `pnpm ci:backend` passes **850** with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean); `pnpm ci:frontend` passes (client 45 tests, workbench 775
  tests, both typechecks, Vite build); the probe, media integration, migration, FSZC, and
  backup-merge suites pass; `e2e/media.spec.ts` passes in full, including video/audio
  uploads, inline players, the Audio/Video tabs, and duration; the full E2E run reports
  267 passed / 3 failed, and all three failures (`browse-interaction`, `fast-add`, and the
  media link test) pass on rerun (56/56) after the Fast Add copy update — the two UI
  failures came from concurrent edits triggering Vite reloads during the run. The
  documentation test passes.
- **Delivered — refinement (2026-11-12, Multiple Choice choices by field name — ADR 0128,
  schema 41):** Multiple Choice choices are now the note-type fields named
  `choice_1`…`choice_12`, sorted numerically; the template's `choice_fields` marker is
  legacy/informational and `correct_field` stays authoritative. `choice_n` stores the nth
  letter (`choice_5` = e, up to `choice_12` = l); review keeps its shuffle and labels
  display positions `a)`–`l)`. The built-in type now ships six choice fields; a clone may
  use twelve, and `choice_13+` names are refused on field edits. Migration
  `0043_mc_twelve_choices` trims the built-in, cleans its notes/option mirror and derived
  indexes, raises the `note_options`/`card_presentation_options` checks to 0–11, and bumps
  the schema to **41** (downgrade restores structure; deleted values are not restored).
  Traceability: `modules/content/{multiple_choice,rendering,service,note_types}.py`,
  `infrastructure/import_export/{csv_export,export_v2}`, `infrastructure/review` models,
  `migrations/versions/0043_mc_twelve_choices.py`,
  `apps/workbench/src/noteTypes/preview.ts`, `noteEditor/NoteEditor.tsx`,
  `e2e/aa-multiple-choice-template.spec.ts`; docs `decisions/0128-*`,
  `architecture/{domain-model,database,workbench}.md`,
  `help/{card-types,note-editor,note-types,transfer}.md`, `product/PROJECT_BRIEF.md`.
  Evidence (2026-11-12): `pnpm ci:backend` passes **826** with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean); `pnpm ci:frontend` passes (client 45 tests, workbench 765
  tests, both typechecks, Vite build); `e2e/aa-multiple-choice-template.spec.ts` passes 7/7,
  including a 12-choice clone and review, and `e2e/zz-note-types-panel.spec.ts` passes 5/5;
  the migration 0043 upgrade → downgrade round-trip and the documentation test pass. The
  full E2E run reported 254 passed / 8 failed: the Note Types test-order failure is fixed
  here, and the remaining failures are unrelated pre-existing areas (decks-sidebar count
  layout, assistant/browse flows, theme contrast, and `.fszc` media reuse).
- **Delivered — refinement (2026-11-12, specialized `.fszc` UWorld container import —
  ADR 0125, schema 40 / media companion 4):** the Transfer panel now separates **Standard**
  (CSV/TSV, Notes JSON, Library JSON) from **Specialized** (one-way UWorld container
  import). A `.fszc` is a ZIP of `manifest.json`, `records/*.json`, and `media/*`; one
  format accepts N records (N = 1 included), an optional single top-level folder, and a
  manifest hint for the target note type. Records name fields on an existing Multiple
  Choice type (the owner's “Uworld tests” clone; no built-in is seeded), use canonical
  choice/correct values, and carry optional tags/priority/retention/revision. Explicit
  `guid` wins; otherwise `source_id` derives `uworld:<source_id>`, so re-imports update.
  Field text uses `asset:<path>`; import reads the raw bytes, ingests them through
  `MediaService.import_many` (new `add_many` repository path; SHA-256 per-user dedupe,
  Recycle Bin restore, one index refresh per batch), and rewrites placeholders to
  `media:<uuid>`. The ZIP is transport only. Entry allow-list, path/duplicate/encryption/
  compression checks, and caps (256 MiB archive, 1 GiB uncompressed, 10,000 entries, 5,000
  records, 1 MiB JSON, 10 MiB image) protect the reader. New multipart
  `POST /v1/import/fszc/inspect` and `POST /v1/import/fszc`; `ImportReportOut.format` gains
  `fszc` with record/media counts. The special panel previews the manifest, note-type
  candidates, fields, counts, warnings, and record errors; multiple files import
  sequentially with an aggregate report. Settings → Data & backups → Transfer adds
  profile-local import (Guess) and export (Tab) separator defaults. No migration.
  Traceability: ADR 0125 →
  `modules/import_export/{fszc,errors,schemas,api,service}.py`,
  `modules/media/{service,models,ports}.py`,
  `infrastructure/media/repositories.py`, `composition.py`, `shared/errors.py`,
  `packages/api-client/src/{client,generated/schema}.ts`,
  `panels/transfer/{TransferPanel,SpecializedImport,fszcImport,transferPreferences}.*`,
  `panels/settings/{SettingsPanel,TransferSettingsSection}.tsx`,
  `scripts/make_fszc_sample.py`, `e2e/{transfer-fszc,shell}.spec.ts`,
  `tests/unit/import_export/test_fszc.py`,
  `tests/integration/transfer/test_fszc_import.py`,
  `tests/integration/media/test_media_bulk_import.py`,
  `tests/{transferPreferences,fszcImport}.test.ts`; docs
  `decisions/0125-*`, `architecture/{database,workbench}.md`, `help/transfer.md`,
  `testing.md`, `contracts/openapi.v1.json`, `CLAUDE.md`. Evidence (2026-11-12):
  `pnpm ci:backend` passes 824 with 7 PostgreSQL skipped (ruff and strict mypy clean);
  `pnpm ci:frontend` passes (client 45 tests, workbench 746 tests across 98 files, both
  typechecks, Vite build); `e2e/transfer-fszc.spec.ts` plus the existing import-review,
  import/export, and deck-export flows pass 5/5 on isolated ports 8323/5323; the
  documentation and OpenAPI snapshot tests pass 6/6. The gated PostgreSQL suite, desktop
  packaging/smoke, and the full E2E suite were not run.
- **Delivered — Slice 30 (2026-11-11, external backup reminders — ADR 0119, schema 40):**
  each desktop profile now has an on-by-default weekly reminder to make a manual external
  copy. Cadence is Daily, Weekly, Monthly, or custom days 1–30, weeks 1–4, months 1–12.
  The due time is the last successful portable export plus one interval, with
  calendar-month clamping; if there is no export, the tracking anchor supplies the start.
  “Later” snoozes by `min(30, max(1, round_half_up(0.2 × interval days)))` from the click.
  Any successful `/backups/export` resets the timer. `mode: dated` treats the configured
  default parent as a destination and writes a fresh
  `library-YYYYMMDD-HHMMSS-manual` child folder; internal snapshots, restores, failed
  exports, and the profile-deletion archive do not reset it. Migration
  `0042_external_backup_reminders` adds enabled/amount/unit/default-directory/started/
  last-export/snooze columns, backfills the anchor, creates default rows for existing
  users, and bumps the schema to **40**. `GET`/`PATCH /v1/maintenance/backups/reminder`
  and `POST .../snooze` keep reminder state outside the full-row backup-settings write;
  `PATCH` forbids server-owned fields. Settings → Data & backups gains the reminder block,
  optional default parent, last/next status, and **Back up to default location**; the
  internal snapshot button became **Snapshot now**. A shell banner polls while visible,
  offers Back up now / Later / Turn off, deep-links to Data & backups when no default is
  set, and sends at most one native notification per due occurrence through
  `platform.notify` with profile-scoped dedupe. Hosted PostgreSQL hides the feature.
  Traceability: ADR 0119 →
  `migrations/versions/0042_external_backup_reminders.py`,
  `modules/maintenance/{settings,reminder,service,schemas,api}.py`,
  `infrastructure/backup/{models,service,reminder_repository}.py`,
  `modules/profiles/service.py`,
  `apps/workbench/src/shell/{externalBackupReminder.ts,ExternalBackupBanner.tsx,settingsIntent.ts,events.ts,help.ts}`,
  `panels/settings/{BackupsSection.tsx,SettingsPanel.tsx}`,
  `packages/api-client/src/client.ts`, `e2e/backups.spec.ts`; docs
  `decisions/0119-*`, `help/{backups,media,profiles}.md`,
  `architecture/{database,workbench}.md`, `product/PROJECT_BRIEF.md`, `testing.md`,
  `README.md`, `CLAUDE.md`. Evidence (2026-11-11): `pnpm ci:backend` passes 761 with 7
  PostgreSQL skipped (ruff and strict mypy clean); the migration round-trip
  upgrade → downgrade → upgrade reaches schema 40; `pnpm ci:frontend` passes (client 40
  tests, workbench 676 tests across 86 files, both typechecks, Vite build);
  `e2e/backups.spec.ts` 7/7 on isolated ports 8321/5321; the documentation and OpenAPI
  snapshot tests pass 6/6; `pnpm desktop:check` is clean and `pnpm desktop:smoke` reports
  schema 40. The packaged installer/WebView2 notification drill,
  `pnpm workbench:e2e:auth`, and the gated PostgreSQL suite were not run.
- **Post-slice refinement (2026-11-11, Profiles window):** the Home sidebar now has a
  **Profiles…** action that opens a non-modal floating manager. It lists profiles with
  initial avatars, last-used time, and Current/Password/Default/Missing badges; supports
  switch with the existing review-pause and dirty-draft warning, create-only new profiles,
  inline rename (active through the profile API, unprotected inactive through a new admin
  CLI `rename`, protected inactive only after opening), password set/change/remove for the
  active profile, typed-name delete with the final archive path and last-profile rule, and
  removing a missing folder from the list without deleting data. It remembers its size
  under a device-level key, and the workbench header/status bar show
  `Local library · <profile>`. Traceability:
  `apps/workbench/src/shell/profile/{ProfileManager,profileModel}.*`,
  `apps/workbench/src/shell/{FloatingWindow,floatingWindowGeometry,ContextualSidebar,StatusBar,Workbench}.*`,
  `apps/api/src/fsrs_cards_api/desktop.py` (`--profile-admin rename`),
  `apps/desktop/src-tauri/src/{profiles,backend,main}.rs`,
  `apps/workbench/src/platform/*`; docs `help/profiles.md`,
  `architecture/workbench.md`, `decisions/0118-*`, `testing.md`. Evidence (2026-11-11):
  `pnpm ci:backend` passes 761 with 7 PostgreSQL skipped; `pnpm ci:frontend` passes
  (workbench 676 tests across 86 files, client 39 tests, both typechecks, Vite build);
  `cargo test` 19/19, `cargo fmt` and `pnpm desktop:check` clean; the documentation test
  passes. `pnpm desktop:backend:build` succeeds; `pnpm desktop:smoke` reports schema 40.
- **Post-slice refinement (2026-11-11, Note Types panel actions):** the panel's ☰ menu is
  now Clone…, Rename…, Delete…, a divider, and Restore… Clone copies the selected type
  with `<Name> (copy)` prefilled; the panel no longer offers New. Delete always opens a
  warning dialog and stays disabled while notes (including soft-deleted ones) reference
  the type. Restore lists the shared built-ins with Hidden/Modified/Default status, clears
  the profile's `note_type_user_prefs` overrides and hidden flag, and uses
  `<Name> (restored)` when a materialized copy holds the factory name; copies and their
  notes are untouched. The list pane is draggable (200–520 px) and remembers its width
  under `fsrs-cards.note-types.list-width.v1`. New `GET /v1/note-types/defaults` and
  `POST /v1/note-types/{id}/restore`. Traceability:
  `modules/content/{models,ports,service,schemas,api}.py`,
  `infrastructure/content/repositories.py`,
  `apps/workbench/src/panels/noteTypes/{NoteTypesPanel.tsx,NoteTypesPanel.module.css,noteTypeListWidth.ts}`,
  `packages/api-client/src/client.ts`, `e2e/zz-note-types-panel.spec.ts`; docs
  `decisions/0030-*` (amendment), `help/note-types.md`,
  `architecture/{workbench,domain-model}.md`, `product/PROJECT_BRIEF.md`.
- **Post-slice refinement (2026-11-11, summary Add and the Notes shortcut):** the
  Overview's Add is shown for all, deck, subdeck, and filtered scopes. It opens the Notes
  editor on a new note (preselecting the scoped deck when there is one) and raises the
  editor's window when the Notes pane is detached. The fixed-sidebar Note Editor shortcut
  raises a detached editor instead of focusing a popout behind the workbench; a stale
  catalogue entry or a popout whose window is gone falls back to a fresh editor. Evidence:
  `e2e/overview.spec.ts` and `e2e/shell.spec.ts` cover the normal, filtered, and detached
  paths; workbench Vitest, typecheck, and build pass.
- **Post-slice refinement (2026-11-11, media links — ADR 0121):** selected field text can
  become a link to a library image. **Link selection to media** captures the selection,
  opens a searchable image picker (24 per page), and splices `[text](media:<uuid>)` in one
  edit; the same selection helper appends if the field changed meanwhile. `CardMarkdown`
  accepts canonical media targets only and opens them in a draggable, resizable, non-modal
  `MediaLinkViewer` on the editor preview, Preview window, Review, hover previews, and
  every other card face; external links still open outside the app. The backend usage
  scanner already counts any `media:<uuid>`, so linked images stay protected. No schema or
  API change. Traceability: ADR 0121 →
  `apps/workbench/src/media/{editorMedia.ts,MediaLinkViewer.tsx,MediaLinkViewer.module.css}`,
  `noteTypes/{CardMarkdown.tsx,cardMarkdownPolicy.ts}`,
  `noteEditor/{NoteEditor.tsx,MediaPickerDialog.tsx,MediaPickerDialog.module.css}`,
  `tests/{editorMedia,cardMarkdown,cardMarkdownPolicy}.test.ts`,
  `e2e/media.spec.ts`, `apps/api/tests/unit/media/test_media_references.py`; docs
  `decisions/0121-*`, `help/{note-editor,media}.md`, `architecture/workbench.md`,
  `testing.md`. Evidence (2026-11-11): `pnpm ci:backend` passes 778 with 7 PostgreSQL
  skipped and ruff/strict mypy clean; `pnpm ci:frontend` passes (client 40 tests,
  workbench 693 tests across 89 files, both typechecks, Vite build); the two new
  `e2e/media.spec.ts` link tests pass 2/2 on isolated ports 8321/5321; the documentation
  test passes. The rest of `e2e/media.spec.ts`, the gated PostgreSQL suite, and desktop
  packaging were not rerun.
- **Post-slice refinement (2026-11-11, field undo/redo — ADR 0122):** the editor toolbar
  now starts with Undo/Redo. A bounded `FieldHistory` (100 whole-field snapshots) records
  the map before every user edit; typing coalesces into ~700 ms runs, toolbar actions are
  discrete steps that also close the run, and moving focus between fields breaks it.
  Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl/Cmd+Y work while a field textarea is focused
  through a listener attached to the editor body, which follows a pane into a popout;
  Tags, dialogs, and the Image Occlusion canvas keep their own behavior. The stack clears
  on New/Open, note-type or field-list changes, Save, and Image Occlusion canvas edits
  (the canvas keeps its own undo, and the field buttons are disabled while the mask editor
  is visible). Undo/redo focuses the changed field and places the caret at the first
  difference. Inline replacements now trim the selection's outer whitespace but keep it in
  the field, so a double-click's trailing space survives Bold, links, media links, images,
  and Cloze. A Save that returns while the user is still typing does not overwrite the
  newer text. No schema or API change. Traceability: ADR 0122 →
  `apps/workbench/src/noteEditor/{fieldHistory.ts,NoteEditor.tsx}`,
  `apps/workbench/src/media/editorMedia.ts`,
  `apps/workbench/tests/{fieldHistory,editorMedia}.test.ts`,
  `apps/workbench/e2e/{notes-editor,media,shell}.spec.ts`; docs `decisions/0122-*`,
  `help/{note-editor,media}.md`, `architecture/workbench.md`, `testing.md`. Evidence
  (2026-11-11): `pnpm ci:backend` passes 778 with 7 PostgreSQL skipped and ruff/strict
  mypy clean; `pnpm ci:frontend` passes (client 40 tests, workbench 711 tests across 90
  files, both typechecks, Vite build); `notes-editor`, `media`, and `image-occlusion` E2E
  pass 32/32 and the detached-pane shortcut test passes 1/1 on isolated ports 8321/5321;
  the documentation test passes. The rest of the E2E suites, the gated PostgreSQL suite,
  and desktop packaging were not rerun.
- **Delivered — refinement (2026-11-12, Media Library maintenance — ADR 0123, media
  companion schema 3):** the Media Library now has resizable list columns (device key
  `fsrs-cards.media.column-widths.v1`, fill Name column, pointer/keyboard/double-click
  resizers), a thumbnail grid adjustable with Ctrl/Cmd + +/- or wheel and a toolbar slider,
  and a profile maximum thumbnail size (default 320 px, range 160–480) in Settings →
  Appearance. Media records can be renamed with F2, the row/tile menu, or Details; the
  dialog lists the used-by notes and changes only `original_name`, never the UUID
  reference, blob path, note text, or backup manifest. Zotero-style tags live in companion
  schema 3 (`media_tags`): canonical casefolded labels, a collapsible tag pane with scoped
  counts and live filtering, multi-tag AND filtering, drag-to-tag (Shift-drop removes),
  Info/Tags/Used-by Details tabs, single/bulk tag editing, and library-wide rename/merge/
  delete. Search matches names and tags as you type; semantic media search is deferred.
  `PATCH /v1/media/{id}`, `GET /v1/media/tags`, `POST /v1/media/bulk-tags`, and
  `POST /v1/media/tags/{rename,delete}` extend the contract; delete-unused accepts the
  active tags. The backup merge now lets the later media snapshot win for mutable metadata
  and tags so a rename/edit during backup is not lost; v2→v3 is an additive companion
  upgrade and v1/v2 backups still restore. Traceability: ADR 0123 →
  `infrastructure/media/{models,store,repositories}.py`,
  `infrastructure/backup/{media,service}.py`,
  `modules/media/{models,schemas,service,api,ports,query,errors,tags}.py`,
  `shared/errors.py`, `migrations` unchanged (main schema 40);
  `apps/workbench/src/panels/media/{MediaPanel,MediaLibraryList,MediaLibraryGrid,MediaLibraryToolbar,MediaDetailsPane,MediaHoverPreview,MediaTagSelector,MediaRenameDialog,MediaTagsDialog,MediaTagManageDialog,mediaColumnWidths,mediaThumbnailSize,mediaTags,mediaTagDrag,mediaPreferences}.*`,
  `panels/settings/{SettingsPanel,MediaThumbnailSettingsSection}.tsx`,
  `media/{MediaContext,MediaThumbnail}.tsx`, `shell/previewPosition.ts`,
  `packages/api-client/src/{client,generated/schema}.ts`,
  `docs/decisions/{README.md,0123-*}`, `docs/help/media.md`,
  `docs/architecture/{workbench,database}.md`, `docs/testing.md`,
  `docs/product/PROJECT_BRIEF.md`, `CLAUDE.md`, `e2e/{media,media-maintenance}.spec.ts`.
  Evidence (2026-11-12): `pnpm ci:backend` passes 796 with 7 PostgreSQL skipped (ruff and
  strict mypy clean); `pnpm ci:frontend` passes (client 42 tests, workbench 729 tests
  across 94 files, both typechecks, Vite build); `e2e/media-maintenance.spec.ts` 3/3 and
  `e2e/media.spec.ts` 11/11 on isolated ports 8321/5321; the companion v1→v3 and v2→v3
  tests, later-snapshot-wins merge tests, and tagged-snapshot test pass.
  `pnpm desktop:backend:build` succeeds and `pnpm desktop:smoke` reports schema 40. The
  packaged installer/WebView2 drill, the gated PostgreSQL suite, and the non-media E2E
  specs were not rerun.
- **Delivered — fix (2026-11-12, Media delete confirmation and Recycle Bin — ADR 0124,
  media companion schema 4):** deleting media no longer runs from a native
  `window.confirm`, which did not gate the action in the desktop WebView. Every media and
  tag destructive action now opens the shared in-panel `MediaConfirmDialog`; Cancel, Escape,
  or a backdrop click leaves data untouched. Delete/Backspace on a focused row or tile
  moves the selected unused images (or the focused unused image) to the Recycle Bin after
  confirmation. Delete is now soft: `media_files.deleted_at` and a
  `(user_id, deleted_at)` index bring the companion store to v4 (additive ALTER; main
  schema 40 unchanged). The toolbar toggles between **Library** and **Recycle Bin (N)**;
  the bin keeps search, type tabs, list/grid, sort, and paging, shows Deleted instead of
  Created, and offers Restore, Delete permanently…, and Empty Recycle Bin… with in-use
  protection. Tags and blobs survive in the bin; content stays readable so bin thumbnails
  work; only purge releases blobs. `GET /v1/media?deleted=true`,
  `GET /v1/media/{id}?include_deleted=true`, `POST /v1/media/restore`,
  `POST /v1/media/purge`, and `POST /v1/media/recycle/empty` extend the contract, and
  `MediaListOut` carries `recycled_count`. Soft delete/restore emit
  `media.changed {deleted:false}`; purge/empty emit `{deleted:true}`. `media-index.csv`,
  backup merge, and portable copies carry `deleted_at`; re-uploading identical bytes
  restores a recycled row. Traceability: ADR 0124 →
  `infrastructure/media/{models,store,repositories,blobs}.py`,
  `infrastructure/backup/{media,service}.py`,
  `modules/media/{models,schemas,service,api,ports,query}.py`,
  `apps/workbench/src/panels/media/{MediaPanel,MediaLibraryList,MediaLibraryGrid,MediaLibraryToolbar,MediaDetailsPane,MediaTagManageDialog,MediaPanel.module.css}`,
  `apps/workbench/src/panels/media/{mediaBinModel.ts,MediaConfirmDialog.tsx}`,
  `media/MediaContext.tsx`,
  `packages/api-client/src/{client,generated/schema}.ts`, `docs/contracts/openapi.v1.json`,
  `e2e/{media,media-recycle-bin}.spec.ts`, `apps/workbench/tests/mediaBinModel.test.ts`;
  docs `docs/decisions/{README.md,0124-*}`, `docs/help/media.md`,
  `docs/architecture/{workbench,database}.md`, `docs/testing.md`,
  `docs/product/PROJECT_BRIEF.md`, `CLAUDE.md`. Evidence (2026-11-12):
  `pnpm ci:backend` passes 804 with 7 PostgreSQL skipped (ruff and strict mypy clean);
  `pnpm client:test` passes 44; `pnpm workbench:test` passes 738 across 96 files; both
  typechecks and the Vite build pass. `e2e/media.spec.ts` 11/11,
  `e2e/media-maintenance.spec.ts` 3/3, and `e2e/media-recycle-bin.spec.ts` 3/3 pass on
  isolated ports 8321–8326/5321–5326; the documentation test
  passes. `pnpm desktop:backend:build` succeeds and `pnpm desktop:smoke` reports main
  schema 40; the companion schema constant is 4. The packaged installer/WebView2 drill and
  the gated PostgreSQL suite were not rerun.
- **Post-slice fix (2026-11-12, blank window after a stale backend):** a desktop dev
  session was still launching the previously built sidecar copied into
  `apps/desktop/src-tauri/target/debug/backend-dist`, which predates the media tag fields
  (the source resource under `src-tauri/backend-dist` was rebuilt, but Tauri's dev resource
  copy is not refreshed by `desktop:backend:build` alone). The new
  Media Library assumed `tags`/`tag_counts` and a render error blanked the whole
  workbench. Tag rendering now tolerates missing tag fields, every Dockview panel is
  wrapped in a `PanelErrorBoundary` that shows the panel name, error, and Retry instead of
  blanking the window, and the bundled backend was rebuilt (`pnpm
  desktop:backend:build`; `pnpm desktop:smoke` reports schema 40). A stale sidecar still
  cannot use the new tag/rename endpoints, so rebuild the desktop backend after backend
  changes and restart the desktop dev app with `FSRS_CARDS_SPAWN_BACKEND=1`. After the fix
  `pnpm ci:frontend` passes (729 workbench tests) and `e2e/media-maintenance.spec.ts` is
  3/3. Traceability: `Workbench.tsx` (`PanelErrorBoundary`),
  `Workbench.module.css`, `panels/media/{MediaLibraryList,MediaLibraryGrid,MediaDetailsPane,MediaTagsDialog,MediaPanel}.tsx`.
- **Post-slice refinement (2026-11-12, live-preview field links — ADR 0126):** note fields
  now use a source-preserving CodeMirror 6 editor. A complete inline `[label](https://example.com)` link
  hides its brackets and target and shows the label in the card-link style; the label
  stays editable in place, emptying it removes the whole link, and Backspace/Delete next to
  the rendered link removes it as a unit. A per-field `<>` toggle reveals the raw Markdown
  without changing the value, dirty state, or history, and Ctrl/Cmd+click on a rendered
  `media:` link opens the floating viewer. Raw Markdown remains the stored/exported value:
  content hashes, CSV/JSON export, Browser columns, search, assistant context, and media
  usage are unchanged. `FieldHistory` remains the undo model with CodeMirror history
  disabled; the capture-phase shortcut listener matches `[data-field-editor]` and the
  editor remounts when a pane moves to a popout. Images and other Markdown stay raw, and
  Fast Add keeps its textareas. New dependencies: `@codemirror/state`, `@codemirror/view`,
  and `@codemirror/commands` (MIT), loaded with the lazy NoteEditor chunk. Traceability:
  ADR 0126 →
  `apps/workbench/src/noteEditor/{MarkdownFieldEditor.tsx,MarkdownFieldEditor.module.css,markdownLinks.ts,markdownLinkPreview.ts,NoteEditor.tsx,NoteEditor.module.css}`,
  `apps/workbench/tests/markdownLinks.test.ts`,
  `apps/workbench/e2e/{markdown-field-links,notes-editor,media,image-occlusion,browse,shell,zz-note-fields}.spec.ts`,
  `apps/workbench/e2e/support/fields.ts`, `apps/workbench/package.json`, `pnpm-lock.yaml`;
  docs `decisions/{0126-*,0058-*,0122-*}`, `help/note-editor.md`,
  `architecture/workbench.md`, `product/PROJECT_BRIEF.md`, `testing.md`. Evidence
  (2026-11-12): `pnpm ci:backend` passes 824 with 7 PostgreSQL skipped (ruff and strict
  mypy clean); `pnpm ci:frontend` passes (client 45 tests, workbench 760 tests across 99
  files, both typechecks, Vite build). The CodeMirror code is in the lazy NoteEditor
  chunk (396 kB / 125 kB gzip); the initial shell chunk is unchanged. `markdownLinks`
  unit tests 14/14; E2E `notes-editor` 11/11, `media` 11/11, `image-occlusion` 11/11, and
  `markdown-field-links` 4/4 pass (37/37); the Browser editor and detached-pane tests pass
  2/2; `zz-note-fields` passes 6/6, all on isolated ports 8321/5321; the documentation
  test passes. The full E2E suite, the gated PostgreSQL suite, and desktop packaging were
  not rerun.
- **Post-slice refinement (2026-11-12, real-size floating Preview — ADR 0133):** the Note
  Editor Preview is now a non-modal `FloatingWindow`. The card renders at 100% (no
  fit-to-window scaling); the card face scrolls while the card tabs, review bar, and Close
  row stay fixed. The window opens at 80% of the owning viewport, is draggable and
  corner-resizable, and is hard-capped at 80%; position and size are saved on move/resize
  end in profile-scoped UI storage
  (`fsrs-cards.note-editor.preview-window.geometry.v1` via `profileStorage()`) and restored
  clamped to the current viewport, including detached panes. Floating-window geometry
  gained fractional maximums and remembered boxes; other windows keep their device-level
  size-only keys. The Preview uses the shared floating-window Escape stack (one topmost
  close, then the host) and returns focus to its trigger. Fast Add and the other floating
  windows are unchanged. Traceability: ADR 0133 →
  `apps/workbench/src/shell/{FloatingWindow.tsx,floatingWindowGeometry.ts}`,
  `apps/workbench/src/noteEditor/{NoteEditor.tsx,NoteEditor.module.css,previewWindowPreferences.ts}`,
  `apps/workbench/tests/{floatingWindowGeometry,previewWindowPreferences,floatingWindowStack}.test.ts`,
  `apps/workbench/e2e/{notes-editor,browse,shell,aa-multiple-choice-template,zz-note-fields,review-deck-options-window,media}.spec.ts`;
  docs `decisions/{0133-*,0127-*}`, `help/note-editor.md`, `architecture/workbench.md`,
  `product/PROJECT_BRIEF.md`, `testing.md`. Evidence (2026-11-12): `pnpm ci:frontend`
  passes (client 47 tests, workbench 812 tests across 104 files, both typechecks, Vite
  build); the focused geometry, preference, storage-usage, and floating-stack Vitest
  suites pass. E2E: `notes-editor` 12/12 (80% open, real-size scroll, pinned bars,
  drag/resize/persist/re-clamp), `media` 13/13, `aa-multiple-choice-template` 7/7,
  `zz-note-fields` 6/6, `review-deck-options-window` 2/2, the Browser preview test, and
  the full `shell` suite 63/63 including the detached-pane Preview; the documentation test
  passes. `pnpm ci:backend`, the rest of the E2E suite, the gated PostgreSQL suite, and
  desktop packaging were not rerun.
- **Delivered — optimization (2026-11-11, desktop startup — ADR 0120):** the boot screen no
  longer waits for work that is not needed to serve the first request. The sidecar skips
  Alembic when `library_meta.schema_version == EXPECTED_SCHEMA_VERSION` **and**
  `alembic_version.version_num == EXPECTED_ALEMBIC_REVISION` (new constant, bumped with
  every revision including data-only ones), imports Alembic only inside `migrate()`, and
  announces `ready` before the automatic backup snapshot and the media sweep. One post-ready
  thread runs the sweep then the due snapshot, then the 60-second backup loop; media safety
  refusals and the pre-migration snapshot stay synchronous. The 60-second due check filters
  filenames to the interval window and opens only in-window candidates for the library
  identity check, `disk_usage` reuses the listing, the workbench polls `backend_info` every
  75 ms, the profile-registry probe overlaps the HTTP probes, identity sync is
  fire-and-forget, and Rust writes `profiles.json` only when it changed. `FSRS_BOOT_TRACE=1`
  logs phase timings to stderr. Traceability: ADR 0120 →
  `apps/api/src/fsrs_cards_api/{boot_trace,desktop,composition}.py`,
  `infrastructure/database/schema.py`, `infrastructure/media/store.py`,
  `infrastructure/backup/service.py`, `modules/maintenance/service.py`,
  `apps/workbench/src/{app/App.tsx,platform/tauri.ts}`,
  `apps/desktop/src-tauri/src/{backend,profiles}.rs`,
  `scripts/measure_real_profile_startup.py`; docs `decisions/0120-*`,
  `architecture/{overview,database,workbench}.md`, `testing.md`. Evidence (2026-11-11):
  `pnpm ci:backend` passes 773 with 7 PostgreSQL skipped (ruff and strict mypy clean);
  `pnpm ci:frontend` passes; `cargo test` 21/21; the documentation test passes;
  `pnpm desktop:backend:build` and `pnpm desktop:smoke` (schema 40) succeed. Frozen
  launch-to-ready on a copy of a real profile: the app phases after imports finish in
  ~22–42 ms and the sweep plus a due snapshot finish ~100 ms **after** `ready`; interleaved
  old/new runs moved the total by 0.0–0.4 s, inside this machine's ±1 s spread, so the
  reliably attributable saving is the maintenance work removed from the ready path. The
  packaged installer/WebView2 drill and the gated PostgreSQL suite were not run.
- **Delivered — Slices 24–29 (2026-11-11, desktop local profiles — ADR 0118, schema 39):**
  the desktop now supports multiple independent local profiles on one Windows account. Each
  profile is a complete library pair (main DB, media companion and image folder, assistant
  index, settings, backups, optional password hash) under
  `%LOCALAPPDATA%\app.fsrscards.workbench\profiles\<id>\`; an app-level `profiles.json`
  registry lists them and records the active profile. The first launch after this change
  renames the old `library\` folder into a profile named **Default**, moves the embedding
  model to the shared `models\` folder, takes a pre-move snapshot, and recovers an
  interrupted move from a marker or orphan folders. The workbench adds a full-screen
  profile picker and a Settings → Profile section (rename, optional 8-character password,
  delete); the command palette adds Switch/Create/Manage profile. Switching stops the
  sidecar, changes `LIBRARY_PATH`, and reloads; an active review is paused first and dirty
  editor drafts are called out. A protected profile locks on every start/restart/switch
  with `423 profile_locked` until `POST /v1/profiles/unlock`; the backend holds the
  unlocked flag, and no unlock secret is stored in browser storage. Password-gated delete
  prepares a self-contained portable archive under `profile-archives\` outside the
  profile, writes a short-lived authorization file, then removes the folder; inactive
  unprotected profiles can be deleted from the picker, inactive locked profiles must be
  opened first, and the last profile cannot be deleted normally. The lock screen's typed-
  name **Erase** escape removes a forgotten-password profile without a backup. Profile-
  level browser preferences are prefixed with the local `user_id`; theme/layout remain
  device-level; the migrated Default profile receives the old unscoped values once, and a
  new profile never inherits another person's assistant keys or saved searches. Hosted
  mode and its email/password accounts are unchanged; the profile router is mounted only
  in local mode. No Alembic migration: schema **39** and media companion schema **2** are
  unchanged. Traceability: ADR 0118 →
  `apps/desktop/src-tauri/src/{profiles,backend,main}.rs`,
  `apps/api/src/fsrs_cards_api/{composition,desktop,app_factory,shared/dependencies}.py`,
  `infrastructure/local_profile.py`, `infrastructure/identity/users.py`,
  `modules/profiles/*`, `modules/identity/*`, `modules/maintenance/*`,
  `tests/integration/profiles/*`, `tests/integration/test_local_profile.py`,
  `tests/integration/test_desktop_entry.py`,
  `apps/workbench/src/app/{App,BootScreen}.tsx`,
  `apps/workbench/src/shell/profile/*`, `apps/workbench/src/shell/profileStorage.ts`,
  `apps/workbench/src/panels/settings/ProfileSettingsSection.tsx`,
  `packages/api-client/src/client.ts`, `e2e` profile shim pending; docs
  `decisions/0118-*`, `help/profiles.md`, `architecture/{overview,database,workbench}.md`,
  `product/PROJECT_BRIEF.md`, `testing.md`, `README.md`, `CLAUDE.md`. Evidence
  (2026-11-11): `pnpm ci:backend` passes 730 with 7 PostgreSQL skipped (ruff and strict
  mypy clean); `pnpm ci:frontend` passes (client 39 tests, workbench 660 tests across 85
  files, both typechecks, Vite build); `cargo test` passes 19/19, `cargo fmt` clean,
  `pnpm desktop:check` clean; `pnpm desktop:backend:build` succeeds and
  `pnpm desktop:smoke` reports schema 39; the documentation test passes.
  `pnpm workbench:e2e` on isolated ports 8321/5321 ran 227 tests: 219 passed, 8 failed.
  The failures are in Browse/deck-sidebar reschedule, Media Library, assistant/semantic
  search/tag-proposal, and theme-contrast areas that the peer working tree also changed;
  no profile screen or profile flow appears in the failure list. The pre-existing E2E
  baseline was not captured before these slices, so those failures are reported rather
  than attributed. Not run in this pass: the packaged installer/WebView2 manual profile
  drill, `pnpm workbench:e2e:auth`, and the gated PostgreSQL suite. Playwright browser mode
  hides profile controls; switching, migration, and folder deletion require the packaged
  desktop drill until a Tauri IPC shim lands.
- **Delivered — refinements (2026-11-11, content-addressed media and tiered automatic
  backups — ADRs 0116–0117, schema 39):** desktop image bytes moved out of
  `library.media.sqlite` into a content-addressed blob root with friendly
  `YYYY/MM/YYYYMMDD-name.ext` files, a schema-2 metadata companion, per-user dedupe,
  reference-counted cleanup, a startup sweep, and a one-time schema-1 migration that keeps
  `*.pre-v2`. Backups now pair the main database with a small media metadata database, a
  JSON manifest, and a per-library incremental image store; restore validates and stages
  the manifest, swaps the image folder with rollback, and supports self-contained portable
  folders (main DB, media metadata, manifest, index, friendly-named images). Automatic
  snapshots run every 30 minutes while the sidecar is open; GFS retention keeps 10 recent,
  7 daily, 4 weekly, and 6 monthly recovery points (all editable), with tier badges and disk
  usage in Settings. Migration `0041_backup_retention_tiers` replaces the fixed daily
  retention with the interval/count columns and bumps the schema to **39**; the companion
  media schema is **2**. Traceability: ADRs 0116/0117 →
  `infrastructure/media/{blobs,store,models,repositories,unit_of_work}.py`,
  `modules/media/{service,ports,models,api}.py`,
  `infrastructure/backup/{service,media,models,settings_repository}.py`,
  `modules/maintenance/{service,settings,schemas,api}.py`,
  `migrations/versions/0041_backup_retention_tiers.py`,
  `desktop.py`, `apps/desktop/src-tauri/src/{backend,restore_media,main}.rs`,
  `src/platform/*`, `panels/settings/BackupsSection.tsx`,
  `packages/api-client/src/client.ts`, `e2e/backups.spec.ts`; docs
  `architecture/{database,workbench}.md`, `testing.md`, `help/{media,transfer}.md`,
  `README.md`, `decisions/{0116,0117}-*`. Evidence (2026-11-11): `pnpm ci:backend` passes
  714 with 7 PostgreSQL skipped (721 collected; ruff and strict mypy clean); the migration
  round-trip reaches schema 39; the focused media schema-1→2 migration, backup, maintenance,
  desktop, and OpenAPI suites pass; client 38 tests; `pnpm ci:frontend` passes (workbench 644
  tests across 82 files, both typechecks, Vite build); `e2e/backups.spec.ts` 2/2 on isolated
  ports; `cargo test` 9/9 and `pnpm desktop:check` clean; `pnpm desktop:backend:build`
  succeeds and `pnpm desktop:smoke` reports schema 39; the documentation test passes 5/5.
  The packaged installer/WebView2 drill, PostgreSQL suite, and a real 10 GB migration timing
  check were not run.
- **Post-slice refinement (2026-11-10, backup folder, retention, and portable copies —
  ADR 0115, schema 38):** Settings → Data & backups can choose a backup folder and the
  number of daily snapshots to keep (1–100, default 10). Manual, pre-migration, and
  pre-restore snapshots remain unpruned. **Save a copy…** writes a verified snapshot plus
  its image companion to any `.sqlite` path; **Restore from file…** validates any backup
  before the confirmed restore. Listings and pruning ignore snapshots whose
  `library_id` differs from the open library, so a shared folder is safe. The
  pre-migration snapshot always stays beside the library (a custom-folder copy is
  best-effort), and an unusable custom folder falls back to the default for daily snapshots
  and is reported in Settings. Restore is desktop-only; the Rust shell owns the folder,
  file, and save pickers, stages the selected pair before stopping the sidecar, and keeps
  rollback files when a rollback fails. Migration `0040_backup_settings` adds
  `backup_settings` and bumps the schema to **38**. Traceability: ADR 0115 →
  `migrations/versions/0040_backup_settings.py`,
  `infrastructure/backup/{service,models,settings_repository}.py`,
  `modules/maintenance/{api,service,settings,schemas,errors}.py`,
  `composition.py`, `desktop.py`, `shared/errors.py`,
  `apps/desktop/src-tauri/src/{main.rs,backend.rs}`,
  `src/platform/{types,tauri,browser}.ts`,
  `panels/settings/{BackupsSection.tsx,backupFileModel.ts}`,
  `packages/api-client/src/client.ts`, `e2e/backups.spec.ts`;
  docs `architecture/{database,workbench}.md`, `testing.md`, `README.md`,
  `decisions/0115-*`. Evidence (2026-11-10): `pnpm ci:backend` passes 700 with 7
  PostgreSQL skipped (ruff and strict mypy clean; 707 collected); the migration round-trip
  `upgrade head → downgrade base → upgrade head` reaches schema 38; `pnpm ci:frontend`
  passes (client 38 tests, workbench 644 tests across 82 files, both typechecks, Vite
  build); `e2e/backups.spec.ts` passes 2/2 on isolated ports 8321/5321; `cargo test` passes
  8/8 and `pnpm desktop:check` is clean; `pnpm desktop:backend:build` succeeds and
  `pnpm desktop:smoke` reports schema 38; the documentation test passes 5/5. The packaged
  installer bundle and the WebView2 restore drill were not re-run in this pass.
- **Post-slice refinement (2026-11-10, Study Now pauses a running set):** the Overview and
  Deck Summary no longer refuse with "End or pause the active session to study this
  scope." Study Now pauses the running set (progress preserved, resumable) and proceeds
  with the requested stream or filtered set, consistent with ADR 0045's one-running-set
  rule. Review shows only the current set or stream, with no controls for other sets;
  paused sets are listed with their scope in Session History and resumed from there.
  Traceability: `src/shell/{runningSession,sessionLabel,deckLabels}.ts`,
  `src/panels/{overview/OverviewPanel,deckSummary/DeckSummaryPanel,review/ReviewPanel,history/HistoryPanel}.tsx`;
  tests `tests/sessionLabel.test.ts`,
  `e2e/{review-stream,session-sets,history-lifecycle}.spec.ts`; docs
  `architecture/{workbench,scheduling}`, `help/browse.md`, `product/PROJECT_BRIEF.md`.
- **Post-slice refinement (2026-11-09, Media Library browser — ADR 0110):** the simple Media
  panel is now a maintenance browser. The `media` pane is titled **Media Library** (saved
  titles normalize without a layout-version bump). It has All / Images / Audio / Video tabs
  with empty audio/video states, a debounced name search, All/Used/Unused filtering, a
  sortable list and a responsive thumbnail grid, sort + direction, page size (25/50/100),
  paging, keyboard/multi-selection, a 400 ms single-owner hover preview, and a details pane
  listing the notes/decks that use the item with **Open note**. `GET /v1/media` gains
  `kind`, `usage`, `q`, `sort`, `direction`, `limit`, and `offset` with `total`,
  `total_bytes`, `unused_count`, `kind_counts`, and a derived `kind`; `GET /v1/media/{id}`
  returns the first 100 used-by references; `POST /v1/media/bulk-delete` and
  `/v1/media/delete-unused` delete only unused rows. List/grid thumbnails are generated in
  the browser with `createImageBitmap` and a separate small LRU; the full-blob cache is
  reserved for details and the hover preview. The main and companion schemas are unchanged.
  Traceability: ADR 0110 →
  `modules/media/{query,schemas,service,api,ports,models}.py`,
  `infrastructure/media/repositories.py`,
  `modules/content/{media_usage,models,ports}.py`,
  `infrastructure/content/repositories.py`, `shared/media_references.py`,
  `src/panels/media/*`, `src/media/{MediaContext,MediaThumbnail,thumbnailMath,MediaKindIcon}.ts(x)`,
  `src/shell/{previewPosition,layout/migrate,panelRegistry}.ts`,
  `packages/api-client/{src/client.ts,tests/client.test.ts}`,
  `e2e/media.spec.ts`; docs `architecture/{workbench,database,domain-model,overview}.md`,
  `help/media.md`, `testing.md`, `product/PROJECT_BRIEF.md`, `decisions/README.md`,
  `CLAUDE.md`. Evidence (2026-11-09): the merged tree passes `pnpm ci:frontend` (client
  36 tests, workbench 630 tests across 78 files, both typechecks, Vite build);
  `e2e/media.spec.ts` passes 8/8 on isolated ports; `pnpm ci:backend` passes 670 with 11
  skipped (ruff and strict mypy clean); the documentation test passes 5/5.
- **Delivered — Slice 22 (2026-11-09, image media library — ADR 0105):** PNG, JPEG, and
  WebP images can be uploaded, pasted, or dropped into note fields. The editor inserts a
  stable `media:<uuid>` reference, and the shared `CardMarkdown` resolver renders it in the
  editor preview, Review, Browse hover previews, Quick Search, and the template preview.
  Image metadata and bytes live in a companion `library.media.sqlite` (`media_meta` schema
  1, `media_files`, unique `(user_id, sha256)`); the main library schema stays **35** and
  no main Alembic revision is consumed. Uploads are validated by signature and dimensions
  (PNG IHDR, JPEG SOF, WebP VP8/VP8L/VP8X), capped at 10 MB, and served only to the owner
  through an authenticated, ETag-addressed endpoint. The workbench fetches the bytes with
  the API client and renders a cached `blob:` URL. A new **Media** panel lists thumbnails,
  dimensions, size, and note usage; in-use images are protected, and **Delete unused**
  removes only unreferenced rows. Desktop backups now write a paired
  `*.media.sqlite` snapshot with the same stem, retention prunes the pair, and Rust restore
  rolls back both sets. **Scope:** audio/video, SVG/GIF, `.apkg`, media bytes in JSON/CSV
  export, sync, thumbnails, and EXIF stripping remain out of scope. Traceability:
  ADR 0105 →
  `infrastructure/media/{models,store,repositories,unit_of_work}.py`,
  `modules/media/{api,service,schemas,models,ports,errors,imageinfo}.py`,
  `modules/content/media_usage.py`, `infrastructure/backup/service.py`,
  `apps/desktop/src-tauri/src/backend.rs`,
  `src/media/{mediaSource,mediaUrlCache,MediaContext,MediaImage,editorMedia}.ts(x)`,
  `src/panels/media/*`, `src/noteEditor/NoteEditor.tsx`,
  `src/noteTypes/{CardMarkdown,cardMarkdownPolicy}.ts(x)`,
  `packages/api-client/src/client.ts`, `docs/help/media.md`,
  `docs/architecture/{database,domain-model,workbench,overview,synchronization,testing}.md`.
  Evidence (2026-11-09): `pnpm ci:backend` passes 630 with 7 PostgreSQL skipped (ruff and
  strict mypy clean); `pnpm ci:frontend` passes (client 32 tests, workbench 590 tests across
  74 files, both typechecks, Vite build); `e2e/media.spec.ts` passes 4/4 on isolated ports;
  `cargo test` passes 7/7; the documentation test passes 5/5.
- **Delivered — Slice 23 (2026-11-09, Cloze Back Extra — ADR 0106):** the built-in Cloze
  note type gains Anki's optional `back_extra` field. The answer appends it below the
  revealed cloze (`<br>\n`) and the question is unchanged; an empty field renders exactly
  as before. Renaming the field rewrites the template's `extra_field`; deleting it drops
  the key. Migration `0038_cloze_back_extra` adds the field to the shared built-in only
  (schema **36**); materialized Cloze copies keep their own definition (ADR 0032). Fast Add
  accepts a cloze type when every non-cloze field is optional, so the stock Cloze stays
  authorable there, and the editor's Cloze toolbar only inserts deletions into the cloze
  field. The Browser Answer column shows Back Extra for Cloze. **Known limits:** older
  Library JSON Cloze exports restore as a suffixed custom copy; an old Cloze note's first
  content save bumps its revision once; fuzzy typed answers, Back Extra authoring in Fast
  Add, and image occlusion remain out of scope. Traceability: ADR 0106 →
  `modules/content/{note_types,rendering,service}.py`, `migrations/versions/0038_cloze_back_extra.py`,
  `src/noteTypes/{preview,quickAdd}.ts`, `src/noteEditor/NoteEditor.tsx`,
  `src/shell/fastAdd/FastAddDialog.tsx`, `docs/architecture/{database,domain-model}.md`,
  `docs/help/{note-types,note-editor,card-types}.md`. Evidence (2026-11-09): the backend
  gate passes (ruff and strict mypy clean; pytest 634 passed with 7 PostgreSQL skipped);
  `pnpm ci:frontend` passes (client 32 tests, workbench 602 tests across 74 files, both
  typechecks, Vite build); the focused `e2e/notes-editor.spec.ts` passes 8/8 on isolated
  ports; the documentation test passes 5/5. No OpenAPI or generated-client diff.
- **Delivered — Refinement (2026-11-09, Fast Add image paste/drop — ADR 0107):** the Fast
  Add question and answer textareas now accept PNG, JPEG, or WebP images pasted or dropped
  onto the field, up to 10 MB. Uploads go through the existing `POST /v1/media` endpoint and
  insert `![name](media:<uuid>)` at the captured selection (append if the field changed
  during the upload; multiple files are joined with blank lines). A muted live line shows
  the upload, Save and `Ctrl/Cmd+Enter` wait for it, and unsupported files or failures are
  reported inline (a failure after close goes to `status.hint`). The captured-selection
  insertion is now a shared pure helper used by the Note Editor and Fast Add; media
  references are stripped from semantic-suggestion input. **Scope:** no image picker or
  preview in Fast Add; no change to formats, limits, storage, or the note payload.
  Traceability: ADR 0107 →
  `src/media/editorMedia.ts`, `src/noteEditor/NoteEditor.tsx`,
  `src/shell/fastAdd/FastAddDialog.tsx`, `tests/editorMedia.test.ts`,
  `e2e/fast-add.spec.ts`, `docs/architecture/workbench.md`, `docs/help/media.md`,
  `docs/testing.md`, `docs/decisions/{README.md,0107-fast-add-image-paste-drop.md}`.
  Evidence (2026-11-09): `pnpm ci:backend` passes 634 with 7 PostgreSQL skipped (ruff and
  strict mypy clean); `pnpm ci:frontend` passes (client 32 tests, workbench 602 tests across
  74 files, both typechecks, Vite build); `e2e/fast-add.spec.ts` passes 18/18 and
  `e2e/media.spec.ts` passes 4/4 on isolated ports; the documentation test passes 5/5.
- **Delivered — Image Occlusion type and read renderer (2026-11-09, ADR 0108):** the last
  Anki stock note type is seeded as the built-in `image_occlusion`, with the `occlusion`
  mask document (rect/ellipse/polygon/freehand/text; normalized points), `image`
  `media:<uuid>` reference, Header, Back Extra, and Comments. Card generation emits one
  card per shape group (or one card for Hide All/Reveal All) and reconciles by template
  ordinal, so geometry edits preserve FSRS state. Review, the note editor preview, the
  template preview, and the preview window render the image with SVG masks for the three
  modes and Toggle Masks; the content API carries a structured `occlusion` payload.
  Migration `0039_image_occlusion` seeds existing libraries and schema is **37**.
  Conversion to/from Image Occlusion is refused and Fast Add excludes it. The note editor's
  canvas follows native Anki: a tool rail (Select, Rectangle, Ellipse, Polygon, Freehand,
  Text, Arrow), a top bar (undo/redo, zoom in/out/fit, grid, snap, mask visibility, delete,
  duplicate, group/ungroup, mask settings), eight resize handles with move/resize, and
  Ctrl/Cmd+D / Ctrl/Cmd+Z / Shift+Z shortcuts. Text and arrow annotations render on the card
  without creating cards; mask color and opacity are stored in the mask document. Paste or
  drop a PNG/JPEG/WebP anywhere in the editor; the canvas fills the editor pane's available
  height, the image is fitted into it at 100% (portrait images use the full height), editor
  masks are translucent over the image, and the fields below scroll into view.
  **Remaining:** stable group IDs across reorder, `.apkg`/IO Enhanced import, and media
  bytes in JSON/CSV export stay out of scope. Traceability: ADR 0108 →
  `modules/content/{occlusion,note_types,rendering,validation,service,models}.py`,
  `modules/sessions/schemas.py`, `migrations/versions/0039_image_occlusion.py`,
  `src/noteTypes/{occlusion.ts,OcclusionCard.tsx}`, `src/panels/review/ReviewPanel.tsx`,
  `src/noteEditor/{NoteEditor,ImageOcclusionEditor}.tsx`,
  `src/noteTypes/{preview,TemplatesEditor}.tsx`, `e2e/image-occlusion.spec.ts`,
  `docs/architecture/image-occlusion.md`. Evidence (2026-11-09): the backend gate passes
  (ruff and strict mypy clean; pytest 649 passed with 7 PostgreSQL skipped);
  `pnpm ci:frontend` passes (client 32 tests, workbench 611 tests across 75 files, both
  typechecks, Vite build); `e2e/image-occlusion.spec.ts` passes 1/1 and the focused
  `notes-editor.spec.ts` passes 8/8 on isolated ports; the documentation test passes 5/5.
  The OpenAPI snapshot and generated client carry `SessionOcclusionOut`.
- **Delivered — Refinement (2026-11-09, read-only Simulation — ADR 0109):** `fsrs-full`
  commit `a1c10c45d81c8fffd0272a6063997fea25e3800b` is the audited pin. `POST
  /v1/simulation/forecast` exposes Schedule (the product forecast) and Upstream (labelled
  separately, never averaged), with Good/Profile outcomes, seed/replicates, optional
  deck/Browser-query scope, and daily caps. `POST /v1/simulation/retention` runs the
  Schedule grid against a daily budget and returns the highest feasible retention (the
  official optimum is deferred). A per-request, read-only `SqlContentUnitOfWork` wrapper
  resolves active cards in the same session, excludes suspended/actively buried cards,
  filters deck/query scope, fills pages without truncating pagination, projects the nearest
  deck retention override onto cards without one, and refuses writes. The new Simulation
  activity/panel (also in the command palette) auto-runs once, requires Run after a control
  change, renders the new/learning/review chart with the static due overlay, totals,
  overload warnings, and the retention table; results carry a signature and data epoch so a
  late response is discarded and card/review/settings/library/deck events mark them stale.
  Request bounds are horizon 1–365, 2–10 retentions, 1–10 replicates, and a 20,000,000
  card-day budget. **No schema migration, no new dependency, no persisted forecasts.**
  **Deferred:** official `optimal_retention`, persisted scenarios, what-if and
  synthetic-history UI, and tag/group/saved-search scopes. Traceability: ADR 0109 →
  `modules/simulation/{api,schemas,service,scoped_uow,errors}.py`,
  `modules/content/service.py` (`_in` scope/context/suspension/burial helpers),
  `composition.py`, `app_factory.py`, `shared/errors.py`,
  `src/panels/simulation/*`, `src/charts/*`,
  `src/shell/{types,panelRegistry,activities,ActivityBar,Workbench}.tsx`,
  `src/shell/layout/schema.ts`, `packages/api-client/src/client.ts`,
  `tests/{unit,integration}/simulation/*`, `tests/simulationModel.test.ts`,
  `e2e/simulation.spec.ts`, `docs/architecture/{simulation,overview,scheduling,workbench}.md`,
  `docs/help/simulation.md`, `docs/SDLC-GOVERNANCE.md`. Evidence (2026-11-09):
  `pnpm ci:backend` passes 649 with 7 PostgreSQL skipped (ruff and strict mypy clean, 186
  source files); the focused simulation suite passes 13/13 after the final edits;
  `pnpm ci:frontend` passes (client 33 tests, workbench 618 tests across 76 files, both
  typechecks, Vite build); `e2e/simulation.spec.ts` passes 4/4 on isolated ports; the
  documentation test passes 5/5; `pnpm desktop:backend:build` succeeds and
  `pnpm desktop:smoke` reports schema 37. The GitHub `FSRS_FULL_REF` repository variable
  still needs the audited SHA set outside the repository.
- **Post-slice refinement (2026-11-09, tabbed Review card actions and floating Deck
  Options):** the Review kebab menu is now a four-tab dialog — **Card**, **Note**,
  **Deck**, and **Media** — with a fixed tab strip and a fixed-height frame, so the Deck
  tab is reachable without scrolling past the Card actions. Assistant is a Card sub-view;
  Media keeps the audio placeholders. The Deck tab's first item, **Options**, opens Deck
  Options in a new shell-owned floating window: drag to move, corner resize, ×/Escape to
  close, a blocking backdrop, and a portal into the Review pane's owning document (so a
  detached Review pane keeps the window in its popout). Review stays mounted and is
  paused while the window is open; closing focuses the same Review pane and fully
  restarts the current repetition — question side, cleared typed input and selection,
  timer at zero, refreshed preset options — and re-serves an answered multiple-choice
  presentation. Deck-row Options still opens the normal Dockview Deck Options pane.
  Traceability: `src/panels/review/{CardActionsMenu.tsx,CardActionsMenu.module.css,cardActionsMenuModel.ts,ReviewPanel.tsx}`,
  `src/shell/{FloatingWindow.tsx,FloatingWindow.module.css,floatingWindowGeometry.ts,events.ts,Workbench.tsx}`,
  `src/panels/browse/EditorWindow.tsx` → `tests/{cardActionsMenu,floatingWindowGeometry}.test.ts`,
  `e2e/{card-actions,review-deck-options-window}.spec.ts`; ADR 0104; docs
  `architecture/workbench.md`, `testing.md`. Evidence (2026-11-09):
  `pnpm workbench:typecheck` clean; `pnpm workbench:test` passes 575 tests across 70
  files; `pnpm workbench:build` succeeds; `e2e/review-deck-options-window.spec.ts`
  passes 2/2; `tests/architecture/test_documentation.py` passes 5/5. The affected
  87-test regression run: 82 passed. The five failures are unrelated to this change:
  four Browse-selection assistant tests in `shell.spec.ts` time out waiting for the
  selection bar (an earlier Browse test leaves the embedded editor pane open, and the
  bar is intentionally hidden in that state; the same failures occur in the full
  suite), and `theme-contrast.spec.ts` still reports its four pre-existing light-theme
  failures (Decks Learn counts at 3.97:1 in the sidebar and command palette, and the AI
  Inbox applied badge at 4.22:1).
- **Post-slice refinement (2026-11-09, editor tag suggestions):** the full Notes editor and
  both Browser editors now show semantic tag chips below the Tags input, reusing the Fast
  Add retrieval engine (650 ms debounce, 100 neighbours, same suppression and 503 latch).
  The row is conditional, wraps to about two lines and scrolls, and costs no height when
  there is nothing to suggest. Chips are click-to-add only and are never merged on Save;
  tags already in the input (typed or loaded from the saved note) are filtered
  case-insensitively. A profile-local preference `fsrs-cards.tag-suggestions.v1`
  (`editorChips`, default on) is controlled in Settings → Assistant & automation → **Note
  editor tag suggestions**, and open editors react through a preference subscription. Fast
  Add keeps its included-versus-optional behavior. Traceability:
  `src/tagSuggestions/{useTagSuggestions.ts,tagSuggestions.ts,tagSuggestionPreferences.ts}`,
  `src/noteEditor/{NoteEditor.tsx,NoteEditor.module.css}`,
  `src/shell/fastAdd/FastAddDialog.tsx`,
  `src/panels/settings/{SettingsPanel.tsx,TagSuggestionSettingsSection.tsx}` →
  `tests/{tagSuggestions,tagSuggestionPreferences,fastAddSuggestions}.test.ts`,
  `e2e/editor-tag-suggestions.spec.ts`; ADR 0101; docs `architecture/workbench.md`,
  `help/note-editor.md`, `testing.md`. Evidence (2026-11-09): `pnpm ci:frontend` clean
  (562 workbench tests across 68 files); `e2e/editor-tag-suggestions.spec.ts` passes 2/2 on
  8012/5184; `e2e/{notes-editor,fast-add}.spec.ts` passes 21/21 on 8013/5185;
  `tests/architecture/test_documentation.py` passes 5/5.
- **Post-slice refinement (2026-11-09, shared flag button):** Review, the full Notes
  editor, and the Browser's embedded/floating editor now share a card-flag button. Single
  click toggles the flag on with the last-used color (profile key
  `fsrs-cards.flags.last.v1`, default Red) or clears it; double-click, ArrowDown, or
  right-click opens the six-color palette plus No flag, and a 250 ms guard prevents a
  double-click from writing twice. The editor maps the previewed card to a saved card by
  template key (cloze by ordinal), reads/writes `GET/PUT /v1/cards/{card_id}/flag`, and
  refreshes on `cards.changed` without reloading the note. A Browser row's `card_id` is
  passed as `initialCardId`, so the editor opens on the selected card; changing the Card
  type selector moves the flag target. New notes and unsaved cards show a disabled button.
  Traceability: `src/shell/{flags.ts,flagGesture.ts,FlagButton.tsx,FlagButton.module.css}`,
  `src/noteEditor/NoteEditor.tsx`, `src/noteTypes/preview.ts`,
  `src/panels/browse/{BrowsePanel.tsx,BrowserEditCard.tsx,EditorWindow.tsx}`,
  `src/panels/review/{ReviewPanel.tsx,CardActionsMenu.tsx}` →
  `tests/{flags,flagGesture,previewCards}.test.ts`, `e2e/flag-button.spec.ts`; ADR 0100;
  docs `architecture/workbench.md`, `help/note-editor.md`, `help/browse.md`.
  Evidence (2026-11-09): `pnpm workbench:typecheck` clean; `pnpm workbench:test` passes 541
  tests across 65 files; `pnpm workbench:build` succeeds; `e2e/flag-button.spec.ts` passes
  3/3 on 8235/5315; `tests/architecture/test_documentation.py` passes 5/5.
- **Post-slice refinement (2026-11-09, Browse and Quick Search search layers):** Browse
  now has a **Search cards** grammar field and a **Search by meaning** semantic field
  combined with AND; semantic search runs only when the meaning is non-empty, and the
  semantic mode, Scope popover, and Quick Search semantic toggle are removed. Grammar
  narrows candidates and meaning ranks within them, so entry order is free. The pin
  commits `{ grammar, meaning }` under `fsrs-cards.browse.pinned-search.v2` (the v1 string
  migrates), re-pin absorbs new layers, unpin folds both back, and the tree stays live.
  Saved searches gain an optional `semantic`; Transfer lists grammar-only entries as
  export scopes. `browse.searchIntent` carries both fields, and assistant/bulk receive the
  resolved semantic note ids instead of parsing the description as grammar. Quick Search
  uses the same two-field model. The two fields share a draggable, hover-visible split
  (30–70%, default 50%) persisted under `fsrs-cards.browse.search-split.v1`; the submit
  button reads **Go**. Traceability:
  `panels/browse/{BrowsePanel.tsx,pinnedFilter.ts,savedSearches.ts,browseMenuModel.ts,searchSplit.ts}`,
  `shell/{browseSearchIntent,savedSearches,quickSearchPreferences}.ts`,
  `panels/{quickSearch/QuickSearchPanel,transfer/TransferPanel}.tsx` →
  `tests/{browse,browseMenuModel,pinnedFilter,quickSearchPreferences,searchSplit}.test.ts`,
  `e2e/{browse,quick-search}.spec.ts`; docs `docs/architecture/workbench.md`,
  `docs/help/browse.md`, [ADR 0099](../decisions/0099-browse-search-layers.md).
  Evidence (2026-11-09): `pnpm ci:frontend` passes (client 29 tests; workbench 540 tests
  across 65 files; production build succeeds); `e2e/browse.spec.ts` 16/16 including the
  draggable-split case; `e2e/browse-menu.spec.ts` 8/8,
  `e2e/decks-sidebar.spec.ts` 6/6, `e2e/quick-search.spec.ts` 7/7, and the Browse-adjacent
  interaction, filter-resize, editor-setting, and shell specs passed in the same run;
  `tests/architecture/test_documentation.py` 5/5. The unrelated light-theme contrast
  failure is tracked as a known issue below.
- **Post-slice refinement (2026-11-09, reorderable Decks sidebar sections):** Pinned,
  Decks, Tags, and Today can be reordered at any time by dragging a section header (drop
  above or below the header midpoint) or pressing Alt+↑/↓; the order lives in
  `fsrs-cards.deck-sidebar.order.v1`, separate from the collapse/size record
  `fsrs-cards.deck-sidebar.sections.v1`, and normalization keeps stored ids, drops
  duplicates/unknowns, and appends missing sections. Organize mode still hides Pinned
  without changing its stored slot. The Study Mode toggle is renamed **Organize decks**.
  Pinned rows now carry the same New/Learn/Due header as Decks (plus the trailing pin
  column) and obey the same width-driven hiding, via a shared `DeckColumnHeader`.
  Traceability:
  `shell/{sidebarOrder.ts,sidebarStackLayout.ts,sidebar/{SidebarStack,SectionHeader}.tsx,sidebar/Sidebar.module.css,ContextualSidebar.tsx,deckTree/{DeckColumnHeader,PinnedDecksPane,DecksPane}.tsx}`
  → `tests/{sidebarOrder,sidebarStack}.test.ts`, `e2e/{decks-sidebar,shell}.spec.ts`;
  docs `architecture/workbench.md`, `product/PROJECT_BRIEF.md`, ADR 0102.
  Evidence (2026-11-09): `pnpm workbench:typecheck` clean; `pnpm workbench:test` passes
  562 tests across 68 files; `pnpm workbench:build` succeeds; `e2e/decks-sidebar.spec.ts`
  7/7 and `e2e/shell.spec.ts` 59/59 on ports 8235/5315; the documentation test passes
  5/5.
- **Post-slice refinement (2026-11-09, virtual All decks row):** the DECKS table begins
  with a virtual **All decks** row above the first real deck. It emits the same
  `overview.scopeRequested` payload as the action-list button, so it focuses/opens the
  Overview on the whole collection; it shows New/Learn/Due totals summed from the
  rolled-up roots, uses the same grid and width hiding, and is highlighted only while
  `deckId === null` and the query is empty (tag/Today scopes do not light it). It has no
  `data-deck-row`, drag, insert-zone, pin, context-menu, or edit behavior; the action-list
  button remains for a collapsed section, and an empty library still shows the row with
  zeros. Traceability: `shell/deckTree/{DecksPane.tsx,deckTreeBuilder.ts}` →
  `tests/deckTree.test.ts`, `e2e/{decks-sidebar,overview}.spec.ts`; docs
  `architecture/workbench.md`, `product/PROJECT_BRIEF.md`, `testing.md`, ADR 0103.
  Evidence (2026-11-09): `pnpm ci:frontend` passes (client 29 tests; workbench 565 tests
  across 68 files; production build succeeds); `e2e/decks-sidebar.spec.ts` plus
  `e2e/overview.spec.ts` pass 8/8 and `e2e/shell.spec.ts` passes 59/59 on ports 8235/5315;
  the documentation test passes 5/5.
- **Known issue / todo (2026-11-09, light-theme contrast; not part of the search-layer
  change):** `e2e/theme-contrast.spec.ts` reports one failure: the command-palette capture
  includes the Assistant Inbox `applied` badge (`span._badge_*._badge_applied_*`, text
  “applied”) at `rgb(15, 119, 15)` on `rgba(221, 221, 221, 1)`, ratio 4.22:1 against the
  4.5:1 AA threshold. The badge uses `--success` on `--surface-3` in
  `panels/assistantInbox/AssistantInboxPanel.module.css` (`.badge_applied`). The
  2026-11-08 audit previously passed with zero failures, so this is either a
  state-dependent capture (an applied batch is visible) or a token pairing missing from
  `tests/themeTokens.test.ts`. Suggested fix: add a readable `--success-text` token or a
  light-theme `--success` override that clears `--surface-3` at 4.5:1, use it for the
  badge, add the pairing to the token test, and re-run the 12-theme audit. Review owner:
  theme/contrast.
- **Post-slice refinement (2026-11-09, hover-thumbnail lifecycle):** Browse and Quick
  Search thumbnails now dismiss on every editor-open path, any pointer-down, a table or
  pane resize under a stationary pointer, window blur or hiding, and pane unmount, in
  addition to leaving the row, scrolling, and Escape. A shared owner registry
  (`shell/hoverPreviewOwner.ts`) allows at most one thumbnail across split panes, detached
  windows, and both panels, and Quick Search portals into its owning document. The fixed
  preview layer drops paint/layout containment so a replaced or unmounted scaled layer
  cannot leave stale composited tiles. Traceability:
  `shell/hoverPreviewOwner.ts`, `panels/browse/{BrowsePanel.tsx,BrowsePanel.module.css}`,
  `panels/quickSearch/{QuickSearchPanel.tsx,QuickSearchPreview.tsx}` →
  `tests/hoverPreviewOwner.test.ts`, `e2e/{browse-interaction,quick-search}.spec.ts`; docs
  `docs/architecture/workbench.md`, `docs/help/browse.md`, `docs/testing.md`,
  [ADR 0091](../decisions/0091-browser-column-model-and-metrics.md).
  Evidence (2026-11-09): `pnpm workbench:typecheck` clean; `pnpm workbench:test` passes
  519 tests across 62 files; `pnpm workbench:build` succeeds;
  `e2e/browse-interaction.spec.ts` 21/21 and `e2e/quick-search.spec.ts` 7/7 on isolated
  ports 8231/5311, including the new editor-open, click, multi-row single-preview,
  pane-close, and Quick Search click/Review dismissal cases; `tests/hoverPreviewOwner.test.ts`
  4/4; `tests/architecture/test_documentation.py` 5/5.
- **Post-slice refinement (2026-11-08, theme system and organized Settings):** Settings
  is now a two-column surface with a category list (Appearance, Study, Review & search,
  Assistant & automation, Data & backups) and card-style sections instead of one long
  stack. Appearance offers System, Default Dark, Default Light, One Dark, Dracula,
  Catppuccin Mocha, Tokyo Night, Nord, Gruvbox Dark, Rosé Pine, Catppuccin Latte,
  Solarized Light, and GitHub Light; each option previews the real palette by nesting
  `[data-theme]`. The choice is profile-local under `fsrs-cards.theme.v1`; `initTheme`
  applies it before React renders, follows the operating system for System, syncs detached
  windows through registered roots and storage events, and dispatches
  `fsrs-cards:theme-changed`. Theme blocks in `styles/tokens.css` add the missing
  `--on-accent`, `--accent-hover`, `--text-xs`, `--text-sm`, and activity-bar tokens, fix
  light-theme activity-bar and status-hint contrast, and let dockview inherit
  `color-scheme`. Traceability: `src/theme/theme.ts`,
  `src/panels/settings/{SettingsPanel,ThemeSettingsSection}.*`,
  `src/styles/{tokens,dockview-theme}.css`, `src/shell/{Workbench,ActivityBar,StatusBar}`,
  `src/noteEditor/NoteEditor.tsx`, `src/main.tsx`, `public/theme-init.js`, `index.html` →
  `tests/theme.test.ts`, `e2e/theme.spec.ts`; docs `docs/architecture/workbench.md`.
  Evidence (2026-11-08): `pnpm workbench:typecheck` clean; `pnpm workbench:test` passes
  485 tests across 59 files; `pnpm workbench:build` succeeds; `e2e/theme.spec.ts` passes
  2/2 on isolated ports 8123/5293; the settings-adjacent specs (`backups`,
  `browse-editor-setting`, `review-shortcuts`, `suggestion-settings`) pass 5/5 on
  8124/5294; `tests/architecture/test_documentation.py` passes 5/5.
- **Post-slice refinement (2026-11-08, theme contrast audit):** every palette now keeps
  normal text at or above WCAG AA (4.5:1) on the surfaces it is used on. `--text-muted`
  was raised across all 12 themes and `--text-secondary`/`--text-primary` were rebalanced
  so primary > secondary > muted stays ordered in dark themes and reversed in light
  themes. New `--accent-text` separates readable accent text/icons from the solid
  `--accent` button background; accent-colored text moved to it, and primary button
  backgrounds that wrongly used `--focus` now use `--accent`. Placeholders follow
  `--text-muted`, and danger/success/warning/activity-bar/status tokens were tuned to pass
  on surface-0/1/2. Traceability: `styles/{tokens,base}.css`,
  `shell/{ActivityBar,StatusBar}.module.css`, 16 component CSS modules using accent/focus
  as text or background, `tests/themeTokens.test.ts`, `e2e/theme-contrast.spec.ts`,
  `docs/architecture/workbench.md`, `docs/testing.md`.
  Evidence (2026-11-08): `pnpm workbench:typecheck` clean; `pnpm workbench:test` passes
  510 tests across 60 files (including 25 token-contrast assertions); `pnpm workbench:build`
  succeeds; `e2e/theme.spec.ts` 2/2 on 8139/5309; the full 12-theme
  `e2e/theme-contrast.spec.ts` audit passes 1/1 with 0 failures on 8142/5312 across the
  shell, Welcome, every activity sidebar, all main panels (including Related Notes),
  menus, card-info/reschedule/Fast Add dialogs, the assistant sidebar, AI Inbox, Deck
  Summary/Options, and the command palette.
- **Post-slice refinement (2026-11-08, toolbar legibility and resizable Browse filters):**
  the note editor's formatting toolbar is legible without changing its layout: disabled
  icons use 0.7 opacity (was 0.45), glyphs are 15px (was 14px), the always-disabled field
  source chip is 0.8 (was 0.55), the choice radio is 0.55 (was 0.3), and the disabled
  Cloze/tool button matches 0.7. The Browse filter pane now has a draggable 1px separator
  that overlays the existing border with zero layout size, so the default 230px width and
  the current appearance do not change. It clamps to 150–480px and leaves at least 240px
  for the table; drag, pointer capture, and Left/Right (10px, Shift 40px) / Home/End
  keyboard control all persist the choice per browser profile under
  `fsrs-cards.browse.filter-width.v1`. Traceability:
  `panels/browse/{BrowsePanel.tsx,BrowsePanel.module.css,filterPane.ts}`,
  `noteEditor/NoteEditor.module.css`, `tests/filterPane.test.ts`,
  `e2e/browse-filter-resize.spec.ts`; docs `docs/architecture/workbench.md`,
  `docs/help/browse.md`, `docs/testing.md`.
  Evidence (2026-11-08): `pnpm workbench:typecheck` clean; `pnpm workbench:test` passes
  515 tests across 61 files; `pnpm workbench:build` succeeds; `e2e/browse-filter-resize`
  passes 1/1 on 8151/5321 (drag width, reload persistence, keyboard adjustment), and the
  affected Browse/search specs pass after the separator label and revealed-row color
  updates.
- **Post-slice refinement (2026-11-08, Settings statistics layout):** the Statistics
  section is now a compact card grid grouped by the six Graphics Statistics tabs instead
  of six full-width checkbox grids. Each card carries the tab description, a
  visible/total count, and its checkbox list; a summary line reports the total visible and
  the **Show all graphs** action sits in the toolbar. The grid is three columns at the
  900px Settings content width and collapses to two or one in a narrow pane. The stored
  preference, immediate `statistics.visibilityChanged` behavior, and hidden-graph
  semantics are unchanged. Traceability:
  `panels/settings/{SettingsPanel.tsx,SettingsPanel.module.css}`; docs
  `docs/architecture/workbench.md`.
  Evidence (2026-11-08): `pnpm workbench:typecheck` clean; `pnpm workbench:test` passes
  515 tests across 61 files; `pnpm workbench:build` succeeds; `e2e/graphics-statistics.spec.ts`
  2/2 and the light `e2e/theme-contrast.spec.ts` 1/1 on 8152/5322; the full 12-theme
  contrast audit passes with 0 failures on 8153/5323.
- **Post-slice refinement (2026-11-08, Browser no-value sort parity — ADR 0098):** one
  shared `browser_sort.py` policy now drives the SQL compiler and the Python oracle.
  No-value rows sort last in both directions; NULL metrics, blank text, zero
  Rep/Rev/Lap/Pos, Flag 0, and no Easyness ratio are no value, while real zeros stay. The
  SQL path coalesces missing field values, drops the original case text from the field tie,
  sorts tag text, and computes Easyness and time averages with float/NULL semantics so
  sub-millisecond averages stay distinct and every no-value row ties in the missing
  partition. Relevance keeps its rank primary with the sort-field rule inside each rank.
  Traceability: ADR 0098, `modules/content/browser_sort.py`,
  `infrastructure/content/search_sql.py`, `modules/content/service.py`,
  `tests/unit/content/test_browser_sort.py`,
  `tests/integration/content/{search_corpus,test_search_equivalence,test_browser_api,test_search_corpus}.py`,
  `docs/architecture/workbench.md`, `docs/help/browse.md`.
  Evidence (2026-11-08): `pnpm ci:backend` passes **587 with 7 PostgreSQL skipped** in
  429 s, including ruff and strict mypy; the SQL/Python equivalence suite covers every
  sort and direction, missing-boundary pagination, case-variant and absent/blank fields,
  multi-tag rows, `field:text`, and sub-millisecond time averages, and passed five
  consecutive runs; the documentation test passes 5/5. The earlier apparent stall was the
  SQL/Python parity loop (about 61 s alone), not a failure. The due-later-today tests now
  use the study calendar (commit 1589815).
- **Refinement (2026-11-07, fsrs-full single scheduler and optimizer — ADR 0097):**
  `apps/api` now depends on `fsrs-full` 0.2.0 (import package `fsrs_core`) and no longer on
  `fsrs-core` or `fsrs-rs-python`. The Rust scheduler arrives through the unchanged
  `PyFsrsEngine` alias; the deleted app-owned optimizer adapter is replaced by
  `fsrs_core.adapters.fsrs.optimizer.RustOptimizer`, injected into `ContentService` as the
  `ParameterOptimizer` port by the composition root. `optimize_preset` applies the returned
  `OptimizationFit` (parameters, counts, duration) through the existing preset
  compare-and-set and append-only `preset_optimizations` row; `optimization_overview`
  keeps its SQL counts and evaluates the library's 400/1,000 and 30-day/twice-reviews
  policy. The architecture import test now forbids `fsrs_core._native`, py-fsrs, and
  `fsrs_rs_python` anywhere in app source. Packaging follows the native dependency: the
  PyInstaller spec collects `fsrs_core`'s extension, the hosted Dockerfile compiles the
  wheel in a Rust builder stage, deploy staging and desktop scripts use
  `Kuremo/fsrs-full`, and CI variables become `FSRS_FULL_REPOSITORY` / `FSRS_FULL_REF`.
  Traceability: ADR 0097 → `apps/api/pyproject.toml`,
  `apps/api/src/fsrs_cards_api/{composition.py,modules/content/service.py}`,
  `tests/unit/content/test_optimizer.py`,
  `tests/architecture/test_import_boundaries.py`,
  `apps/desktop/backend/fsrs_cards_api.spec`, `scripts/build_desktop_backend.py`,
  `scripts/prepare_deploy_context.py`, `deploy/{Dockerfile,README.md}`,
  `.github/{actions/checkout-siblings/action.yml,workflows/ci.yml,workflows/e2e.yml}`;
  docs `docs/architecture/{overview,scheduling,database,domain-model}.md`,
  `docs/{testing,SDLC-GOVERNANCE}.md`, `CLAUDE.md`, `README.md`.
  Evidence (2026-11-07): `uv run ruff check .` and `uv run mypy src` are clean;
  `pnpm ci:backend` passes 550 with the 7 PostgreSQL tests skipped without
  `TEST_POSTGRES_URL`, including the rewritten optimizer boundary tests; the
  Alembic upgrade → downgrade base → upgrade round-trip passes; the documentation
  integrity test passes. `fsrs_core` resolves to `Kuremo/fsrs-full`, and neither py-fsrs
  nor `fsrs-rs-python` is installed. `pnpm desktop:backend:build` succeeds (the frozen tree
  contains `_internal/fsrs_core/_native.pyd`) and `pnpm desktop:smoke` reports
  `desktop backend smoke ok`. The hosted image builds from
  `scripts/prepare_deploy_context.py` + `deploy/Dockerfile`, and its runtime reports
  `fsrs_core 0.2.0`, `RustOptimizer`, and neither py-fsrs nor `fsrs-rs-python`.
  Playwright was not run in this pass.
- **Due/overdue display consistency (2026-11-06):** new cards read `New` in the Browse Due
  column and Card Info (they are never due or overdue); the Decks sidebar's New/Learn/Due
  counts exclude suspended and buried cards, matching the Today buckets and Overview
  (ADR 0079, ADR 0087). No schema, API, or migration change.
- **AI assistant (2026-11-04):** the capability plan is in
  [ai-assistant-roadmap.md](ai-assistant-roadmap.md). Phase 0 is complete (brief revision,
  ADRs 0059–0062, `docs/architecture/assistant.md`). **Slice A1 is delivered:** the context
  bridge and **Explain this card** are implemented. `shell/assistantContext.ts` defines a
  review-card or browse-selection context with bounds and a provider prompt block; panels
  emit `assistant.openRequested`; the shell opens the secondary sidebar and the assistant
  shows a removable chip, fetches the note by ID at send time under the library-read
  consent, stores the context on the chat turn, and renders it in the transcript. Browse
  adds **Ask assistant** with the active query; Assistant settings gains a help link. No
  backend, OpenAPI, schema, or migration change; Vitest 249/249 and three new Playwright
  context flows pass. **Slice A2 is delivered:** schema 23 adds user-scoped proposal
  batches, items, and append-only events; `modules/assistant/` validates note drafts
  against the live note type and deck, stores them in the AI Inbox, and applies an approved
  batch through `ContentService` in one transaction with deterministic GUIDs, duplicate
  skipping, reject, and undo. Assistant settings adds per-provider **Propose changes**
  consent and the provenance toggle; the assistant gains `get_note_type`, `propose_notes`,
  and `get_inbox_summary`; proposal receipts open the new AI Inbox panel, which groups by
  deck and offers Approve/Reject/Undo/Edit the created note. Pre-approval prefilled editing
  is deferred to A5. `pnpm ci:backend` passes 403 with 7 PostgreSQL skipped (including the
  migration round-trip), `pnpm ci:frontend` passes with 252 workbench tests, and the four
  assistant Playwright flows pass. The full local Playwright suite is 91/93; the two
  remaining scoped-session tests pass alone and fail only in the shared-library full run
  (ordering/capacity in the shared test library).
  **Slice A3 is delivered:** schema 24 adds the hosted `retrieval_documents` table, while
  SQLite uses the derived sidecar `<library>.assistant-index.sqlite`. `modules/retrieval/`
  indexes notes in bounded batches by `content_hash` with a local ONNX embedder (English
  `all-MiniLM-L6-v2` originally; multilingual `paraphrase-multilingual-MiniLM-L12-v2`
  since 2026-11-05, ADR 0070) or a deterministic test embedder, ranks by cosine similarity,
  and supports browser-grammar filters, status, index, and rebuild. The assistant gains
  `find_related`; Browse gains **Related** for one selected note and opens the
  `related-notes` panel with coverage, indexing progress, hits, and **Open note**. The model
  download script pins both files and SHA-256; PyInstaller collects the runtime and
  `pnpm desktop:smoke` verifies the frozen backend reports retrieval available with the
  model present and unavailable without it. `pnpm ci:backend` passes 420 with 7 PostgreSQL
  skipped, `pnpm ci:frontend` passes with 256 workbench tests, and the full local
  Playwright suite is 93/95 with the related-notes flow passing and the two remaining
  scoped-session tests passing alone (shared-library ordering/capacity). A 1,000-note
  benchmark was delivered in A9; int8 quantization remains deferred.
  **Slice A8 is delivered:** schema 25 adds hashed, expiring, revocable `automation_tokens`
  and append-only `automation_token_events`; a separate `/v1/bridge/*` surface accepts only
  those tokens and exposes search, note/note-type/deck/tag reads, related search, proposal
  creation, and inbox counts — never approval, deletion, settings, scheduling, or token
  management. Read tokens cannot propose; propose tokens have no approve route; calls are
  rate-limited and audited. Settings gains an **External assistant** section that creates a
  token once, copies an MCP configuration, lists usage, and revokes it. The stdio MCP server
  (`apps/api/scripts/assistant_mcp.py`, MCP 2.x) exposes nine read/propose tools and no
  approval tool; it runs via `uv run` and fails closed when the app is closed. `pnpm
  ci:backend` passes 428 with 7 PostgreSQL skipped, `pnpm ci:frontend` passes, and the full
  local Playwright suite is 94/96 with the Settings token flow passing and the two remaining
  scoped-session tests passing alone.
  **Slice A4 is delivered:** Browse **Ask assistant** works with selected notes or the
  active filter; `get_selection` pages a selection or query (≤50 notes, 600-character
  previews); `propose_tags` drafts uniform add/remove/replace changes over the selection or
  a query scope (≤2,000 notes, ≤20 tags, 64 characters), intersecting explicit note IDs
  with the active selection. Approval applies tags, canonical hashes, and revisions in one
  transaction, preserves `marked`, and stores before/after tags for undo; undo conflicts
  after a manual tag edit. The AI Inbox renders tag proposals with mode, tag chips, count,
  and sample. The bridge exposes the same selection/tag endpoints with read/propose scopes.
  No schema migration. `pnpm ci:backend` passes 439 with 7 PostgreSQL skipped,
  `pnpm ci:frontend` passes with 259 workbench tests, and the Browse-filter → tag-proposal
  → approval Playwright flow passes. The full local Playwright run overlapped concurrent
  Browse drag/quick-search edits; the A4 flow and the affected Browse/scoped-session tests
  pass when run alone. The owner asked to **pause before A5** (rewrite and explanation
  proposals).
  **Slice A5 is delivered:** `propose_updates` drafts changed field values for existing
  notes (≤20 items; changed values only, merged into the current full field map on
  approval), and Review's ⋯ menu has **Rewrite for clarity**. `POST
  /v1/assistant/update-proposals` stores the changed values, the full before map, and the
  pre-proposal `content_hash`; approval revalidates every item, writes in one transaction
  with a compare-and-set, and reports `proposal_conflict` when the note was edited after
  the proposal. A Browse turn confines the rewrite to the active selection; a review card
  carries no selection. The AI Inbox renders a before/after diff of the changed fields and
  the model's reason; undo restores the before values while the note is unchanged. Field
  edits preserve every card's FSRS state, tags, and `marked`. The bridge exposes the same
  endpoint under `propose` scope. No schema migration. `pnpm ci:backend` passes 446 with 7
  PostgreSQL skipped, and the focused rewrite → approve → review Playwright flow passes
  with the updated note and an unchanged due date. `pnpm ci:frontend` could not complete
  because a concurrent workstream was mid-edit on the untracked
  `panels/browse/{BrowseRowMenu.tsx,BrowseRowMenu.ts,BrowseRowMenu.module.css}` files; the
  284 workbench tests and client typecheck/tests pass, while the workbench typecheck fails
  only in those files and `BrowsePanel.tsx`. The documentation integrity test passes.
  **Slice A6 is delivered:** the assistant gains `list_presets`, `propose_decks`, and
  `propose_moves`. A deck proposal is a client-keyed tree validated against live decks and
  presets; duplicate sibling names, unknown parents, cycles, and missing presets are
  rejected or shown as `needs_fix`, and approval creates every deck parents-first in one
  transaction. A move proposal covers an explicit note set, a query, or the active
  selection (≤2,000 notes) and previews the destination path, note count, sample, and a
  warning that the destination preset applies; approval changes only `notes.deck_id` and
  the cards' `preset_id`. Undo deletes created decks only while empty and returns each
  moved note while it is still in the destination. The bridge exposes `/v1/bridge/presets`
  and both proposal endpoints, and the MCP server now also exposes the selection, tag, and
  rewrite tools for surface parity. No schema migration. `pnpm ci:backend` passes 454 with
  7 PostgreSQL skipped; `pnpm ci:frontend` passes with 301 workbench tests, both
  typechecks, and the Vite build; the focused deck-proposal → approve → deck-sidebar
  Playwright flow passes; the documentation integrity test passes.
  **Slice A7 is delivered:** Browse's **Bulk assistant** hands the selection or active
  filter to a setup card in the assistant, which resolves up to 2,000 note ids once and
  walks them in batches of 5–50, one provider turn per batch. Each turn drafts a tag
  proposal for exactly that batch; the job card shows a progress bar, the created proposal
  batches, estimated provider calls before starting, and Pause/Resume/Cancel job. The job
  record (instruction, cursor, receipts, status) persists in the browser profile, so a
  reload pauses it and Resume continues at the next batch; closing the panel stops the loop
  between batches. Nothing is applied without approval. The server now caps proposal
  creation at 60 batches per user per hour (429 `rate_limited`), on top of the bridge's
  per-token limit. No schema migration. `pnpm ci:backend` passes 456 with 7 PostgreSQL
  skipped; `pnpm ci:frontend` passes with 309 workbench tests, both typechecks, and the
  Vite build; the focused seven-note/two-batch Playwright job passes and the documentation
  integrity test passes.
  **Slice A9 is delivered:** a golden retrieval fixture (12 notes, 12 queries) gates
  recall@1 ≥ 0.90, recall@3 = 1.00, and MRR ≥ 0.93 on the deterministic hashing embedder
  (current: 1.00/1.00/1.00); prompt-injection fixtures prove injected note text stays data,
  no bridge approval route exists, and reading never applies a proposal; 19 malformed
  payloads plus invalid path/query parameters return 4xx envelopes instead of 500s;
  `scripts/benchmark_retrieval.py` records ranking latency (10k notes p95 ≈ 0.37 s, 50k p95
  ≈ 1.95 s with in-memory vectors); and `TextEmbedder` now documents its L2-normalization
  contract, so search no longer renormalizes stored vectors per query. The privacy review
  is recorded in `assistant.md` §12. No schema migration; the desktop build/smoke/bundle and
  both full E2E suites remain release-checklist items.
- **Post-slice refinement (2026-11-06, per-user Browser editor default — ADR 0092):** the
  embedded Browser card editor now starts closed. Settings gains **Browser editor** →
  **Open the card editor when the Browser opens** (default off); the choice lives in the
  per-user `browser_settings` table (migration `0037`, schema 35, `editor_open` default
  false) and a nested `browser` object on `GET/PATCH /v1/settings`, saved with the existing
  version compare-and-set and not exported with the library. The Browser reads it when the
  panel mounts and applies it; the pane's show/hide toggle (toolbar, editor header, View
  menu) writes the new state back, refetching once on a `409`. View → **Editor Layout** only
  reveals the pane for the session. Dock and size stay browser-local under
  `fsrs-cards.browse.editor-pane.v1`; the old stored open flag is ignored. The shared
  schema constant and its version assertions moved to 35, and the unfinished
  `rescheduleCard` rename in the Browse/Review menus was completed so the gate could run.
  Traceability: ADR 0092 →
  `migrations/versions/0037_browser_settings.py`,
  `modules/content/browser_settings.py`,
  `modules/content/{models,schemas,service,api,ports}.py`,
  `infrastructure/content/{models,repositories,unit_of_work}.py`,
  `infrastructure/database/schema.py`,
  `panels/settings/{SettingsPanel,BrowserEditorSettingsSection}.tsx`,
  `panels/browse/{BrowsePanel,editorPane}.ts` →
  `tests/integration/content/test_content_api.py`,
  `tests/integration/{test_migrations,test_migration_0037,test_desktop_entry}.py`,
  `apps/workbench/tests/browse.test.ts`,
  `e2e/{browse,browse-editor-setting}.spec.ts`; docs
  `docs/architecture/{workbench,database}.md`, `docs/help/browse.md`,
  `docs/testing.md`.
  Evidence (2026-11-06): `pnpm ci:backend` passes 548 with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean); `pnpm ci:frontend` passes with 417 workbench tests, 27
  client tests, both typechecks, and the Vite build. Focused Playwright passes:
  `browse-editor-setting.spec.ts` 1/1, `browse.spec.ts` 11/11, `browse-menu.spec.ts` 8/8.
  The full local Playwright suite was not re-run; the working tree also carries the
  concurrent unified-reschedule work.

- **Post-slice refinement (2026-11-06, unified Reschedule — ADR 0093):** **Set due date** and
  **Postpone** collapse into one **Reschedule…** action in the Browser row menu, the Cards
  menu, and the Review card menu, all opening the shared `RescheduleDialog`. The target is
  an absolute study day from a short duration (`1d`, `3w`, `4m`, `2.5m`, `1y`, `2y 3m`) or
  an inline calendar; each card is compared with its own due day and recorded as postponed,
  advanced, or unchanged. `POST /v1/cards/{id}/reschedule` replaces the former due-date and
  postpone endpoints; `card_schedule_changes` (migration `0036`, schema 34) stores the kind,
  old/new due, and days moved, while only postponements increment the Browser **Pos**
  column. Spread distributes a multi-card selection evenly across an inclusive range,
  priority 5 first. The per-card relative delay ("mercy") is deferred. Traceability: ADR
  0093 →
  `migrations/versions/0036_card_schedule_changes.py`,
  `modules/content/{schemas,service,api,ports}.py`,
  `infrastructure/content/{models,repositories,unit_of_work,browser_index}.py`,
  `packages/api-client/src/client.ts`, `src/shell/reschedule/*`,
  `panels/browse/{BrowsePanel,rowMenuModel,browseMenuModel}.tsx`,
  `panels/review/{CardActionsMenu,ReviewPanel}.tsx` →
  `tests/integration/content/{test_content_service,test_content_api,test_browser_api}.py`,
  `apps/workbench/tests/{rescheduleMath,browseInteraction,browseMenuModel}.test.ts`,
  `e2e/{browse-interaction,card-actions}.spec.ts`; docs
  `docs/architecture/{domain-model,scheduling,workbench,database}.md`,
  `docs/help/browse.md`, `docs/testing.md`.

- **Post-slice refinement (2026-11-06, configurable Fast Add suggestions — ADR 0090):**
  Settings gains **Fast Add suggestions**: maximum tags 4–10 (default 7), tag minimum
  similarity 20–100% (default 30%), maximum decks 2–8 (default 4), and deck minimum
  similarity 20–100% (default 30%). They live in a per-user `suggestion_settings` table
  (migration `0033`, schema 31) and a nested `suggestions` object on `GET/PATCH /v1/settings`,
  saved with the existing version compare-and-set. The retrieval service applies them
  server-side: up to 100 neighbours are considered, tags and decks vote over independent
  weighted sets with absolute minimum cosine similarity, the hidden relative floor and the
  deck 50%-share gate are gone, and the response is capped at the configured maxima. Fast
  Add renders every returned deck hint (advisory, mouse-only; never auto-applies) as well as
  every tag chip; the settings are not exported with the library.
  Traceability: ADR 0090 →
  `migrations/versions/0033_suggestion_settings.py`,
  `modules/content/{suggestion_settings,models,schemas,service,api}.py`,
  `infrastructure/content/{models,repositories,unit_of_work}.py`,
  `modules/content/ports.py`, `modules/retrieval/{suggestions,service}.py`,
  `panels/settings/{SettingsPanel,SuggestionSettingsSection,suggestionSettings}` →
  `tests/integration/content/{test_content_api,test_content_service}.py`,
  `tests/integration/retrieval/test_retrieval_api.py`,
  `tests/unit/retrieval/test_suggestions.py`,
  `tests/integration/{test_migrations,test_migration_0033}.py`,
  `apps/workbench/tests/suggestionSettings.test.ts`,
  `e2e/suggestion-settings.spec.ts`; docs
  `docs/architecture/{workbench,database}.md`, `docs/testing.md`.
  Evidence (2026-11-06): `pnpm ci:backend` passes 540 with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean), including the settings API/service, migration 0033 and the
  round-trip, per-type aggregation, and the configured caps/floors; `pnpm ci:frontend`
  passes with client 26, workbench 405, both typechecks, and the Vite build.
  `e2e/suggestion-settings.spec.ts` passes 2/2 (settings persistence and multiple deck
  hints), `e2e/fast-add.spec.ts` 13/13, and the documentation test passes. The full local
  Playwright suite was not re-run; the working tree also carries concurrent work.

- **Post-slice refinement (2026-11-06, pinned Browse filter — ADR 0089):** a pin icon keeps
  a live grammar filter independent of the search box, persisted under
  `fsrs-cards.browse.pinned-filter.v1` and shared by mounted panels. Pinning moves the
  committed query into a chip and clears the box; sidebar/saved-search clicks edit the pin,
  Clear clears only the text, and unpinning returns the pin to the box. Keyword rows use
  `(pin) (text)`; semantic retrieval uses the pin as `filter` and the typed text as its
  query, and the projection passes the pin as `query` alongside `note_ids`. The existing
  Scope popover edits the same pin and gains a custom-filter field. External Browse search
  intents clear the pin. No backend, API, or schema change.
  Traceability: `panels/browse/{BrowsePanel.tsx,pinnedFilter.ts,browseUtils.ts,BrowsePanel.module.css,browseMenuModel.ts}`,
  `panels/browse/BrowseMenuBar.tsx` →
  `apps/workbench/tests/{pinnedFilter.test.ts,browse.test.ts,browseMenuModel.test.ts}`,
  `e2e/browse.spec.ts`; docs ADR 0089, `docs/architecture/workbench.md`,
  `docs/help/browse.md`, `docs/testing.md`.
  Evidence (2026-11-05/06): workbench typecheck clean, Vitest 402/402,
  `e2e/browse.spec.ts` 11/11 and `e2e/browse-menu.spec.ts` 8/8 on isolated ports 8023/5193;
  documentation gate 5/5.
- **Post-slice refinement (2026-11-06, Browse section-title reset and Untagged):** the five
  reorderable Browse-sidebar titles (Flags, Card State, Decks, Note Types, Tags) now have a
  chevron that owns expand/collapse; clicking the title clears both the typed query and the
  pinned filter to show the whole collection, and does nothing when both are empty. The
  clickable title shows a pointer cursor; the grip keeps the grab cursor. Saved
  Searches and Today keep their single toggle header. The Tags section gains a fixed
  **Untagged** row using `-tag:*` (no count), and Alt-clicking an already negated term now
  inverts it instead of producing `--term`. Drop-before/after measures the whole title row,
  not the chevron. No backend, API, or schema change.
  Traceability: `panels/browse/{BrowsePanel.tsx,BrowsePanel.module.css,browseUtils.ts}` →
  `apps/workbench/tests/browse.test.ts`, `e2e/browse.spec.ts`; docs ADR 0094,
  `docs/architecture/workbench.md`, `docs/help/browse.md`, `docs/testing.md`.
  Evidence (2026-11-06): workbench typecheck clean, Vitest 428/428, `e2e/browse.spec.ts`
  13/13 on isolated ports 8031/5201, `e2e/browse-menu.spec.ts` plus
  `e2e/browse-interaction.spec.ts` 25/25 on 8032/5202; documentation gate 5/5.
- **Post-slice refinement (2026-11-06, Browse sidebar multi-select — ADR 0096):** the left
  filter sidebar is now a multi-select facet builder. A plain click replaces the filter;
  Ctrl/Cmd toggles an included value, Alt toggles an excluded value, and Shift selects the
  rendered range inside one top-level section. Values in one section OR and sections AND;
  excluded rows use a struck-through label, a leading `−`, and `aria-pressed="mixed"`. A new
  pure parser (`sidebarSelection.ts`) re-derives the checks from the committed query
  (same-facet OR groups, negation, Today buckets, Untagged, quoted values, note-type
  aliases), preserves terms it cannot represent as opaque text, and serializes canonically.
  While pinned, the tree reflects the pin only; saved-search rows replace the filter and
  ignore modifiers. No backend, API, or schema change.
  Traceability: `panels/browse/{sidebarSelection.ts,BrowsePanel.tsx,BrowsePanel.module.css,browseUtils.ts}`
  → `apps/workbench/tests/{sidebarSelection.test.ts,browse.test.ts}`, `e2e/browse.spec.ts`;
  docs ADR 0096, `docs/architecture/workbench.md`, `docs/help/browse.md`,
  `docs/testing.md`.
  Evidence (2026-11-06): workbench typecheck clean, Vitest 468/468, `e2e/browse.spec.ts`
  14/14 on isolated ports 8042/5212, `e2e/browse-menu.spec.ts` plus
  `e2e/browse-interaction.spec.ts` 25/25 on 8043/5213; documentation gate 5/5.
- **Post-slice refinement (2026-11-05, Quick Search totals and expansion — ADR 0084):**
  Quick Search rows are 1–20 with a default of 10. The panel states the exact match total
  (`Showing 10 of 47 matches`); keyword mode uses the browser page total and semantic mode
  the new `matched` count in the retrieval response (ranked notes after the minimum
  similarity, before the limit). **Show more** expands the list to 20 when the setting is
  lower; **Open in Browser** remains for the rest. The Browser's semantic result default
  rises to 40 (still 1–100). The extra-row probe is removed. OpenAPI/client types
  regenerated; no schema migration or scheduler change.
  Traceability: `modules/retrieval/{models.py,schemas.py,service.py,api.py}`,
  `panels/quickSearch/{QuickSearchPanel.tsx,retrievalAdapter.ts}`,
  `shell/{quickSearchPreferences.ts,searchPreferences.ts}`,
  `panels/settings/{QuickSearchSettingsSection.tsx,BrowserSearchSettingsSection.tsx}` →
  `apps/api/tests/integration/retrieval/test_retrieval_api.py`,
  `apps/workbench/tests/{quickSearchPreferences.test.ts,quickSearch.test.ts,searchPreferences.test.ts}`,
  `e2e/quick-search.spec.ts`; docs ADR 0084, `docs/architecture/workbench.md`,
  `docs/help/browse.md`, `docs/testing.md`.
  Evidence (2026-11-05): workbench typecheck/build clean, Vitest 395/395, client 26/26,
  `e2e/quick-search.spec.ts` 6/6 on isolated ports 8023/5193; backend ruff/mypy clean and
  full suite 527 passed/7 skipped; documentation gate 5/5.
- **Post-slice refinement (2026-11-05, Quick Search semantic match badge):** Quick Search
  semantic rows now show the shared `#rank · NN%` badge to the left of the text, using the
  same formatter and title as the Browser's Match column. The rank follows the retrieval
  order after the one-extra-row probe is sliced off; keyword rows have no badge.
  Traceability: `panels/quickSearch/{QuickSearchPanel.tsx,QuickSearchPanel.module.css,quickSearchResults.ts}`,
  `shell/semanticMatch.ts`, `panels/browse/BrowsePanel.tsx` →
  `apps/workbench/tests/quickSearch.test.ts`, `e2e/quick-search.spec.ts`; docs
  `docs/architecture/workbench.md`, `docs/help/browse.md`.
  Evidence (2026-11-05): workbench typecheck clean, Vitest 395/395, and
  `e2e/quick-search.spec.ts` 6/6 on isolated ports 8023/5193.
- **Post-slice refinement (2026-11-05, exclude-from-search fields in semantic retrieval —
  ADR 0083):** semantic indexing now embeds only note fields not marked **exclude from
  search**; the full field map stays in hit, preview, and assistant-selection payloads. The
  retrieval document hash combines the canonical content hash, a note-type signature
  (ordinal, name, exclusion flag, key), and a document version, so toggling exclusion or
  editing field metadata marks the affected vectors stale and **Index now** re-embeds them.
  No schema migration; canonical `note_hashes` used by assistant selection checks are
  unchanged.
  Traceability: `modules/content/{models.py,ports.py,service.py}`,
  `infrastructure/content/repositories.py`, `modules/retrieval/service.py` →
  `tests/integration/retrieval/test_retrieval_api.py`; docs ADR 0083,
  `docs/architecture/{assistant.md,workbench.md}`, `docs/help/{browse.md,note-types.md}`,
  `docs/testing.md`.
  Evidence (2026-11-05): backend ruff and mypy clean; full suite 527 passed/7 skipped,
  including the new exclusion/invalidation test; documentation gate 5/5. No frontend or
  schema change.
- **Post-slice refinement (2026-11-05, quick note types and cloze capture — ADR 0082):**
  every note type's Options surface gains **Include in quick note type selector**;
  schema 29 (`0029_quick_add_note_types`) adds the canonical `note_types.quick_add` and a
  nullable per-user override, with the shared Basic and Cloze rows marked by default;
  data-only `0031_quick_add_materialized_defaults` marks pre-existing user copies when the
  shared default was hidden by a field/template edit, and data-only
  `0032_optional_basic_copy_back` clears the required answer flag on those copies (ADR
  0074 completion).
  Fast Add's lower-left footer chip is now a click-only pull-down selector (skipped by
  Tab) listing marked types it can author (basic types whose extra fields are optional, or
  single-field cloze); a
  materialized copy inherits the flag,
  new clones start unmarked, and if nothing is marked every eligible type is offered as a
  fallback. Basic is the initial default; the chosen type is remembered per profile. The
  dialog opens from the activity-bar tooltip **Quick note (Ctrl + Alt + N)**. Cloze capture
  uses one textarea and
  a braces button that wraps the selection in `{{cN::…}}` at the next ordinal (or inserts
  `{{cN::text}}` and selects it); a cloze note with no deletion is rejected locally. Library
  JSON export/import carries the flag for custom types and per-user overrides.
  Semantic tag suggestions now consider up to 100 neighbours and return at most 7 tags;
  a muted line explains a thin or unavailable index, clearing the Tags field restores
  included chips, and the deck hint remains an advisory, mouse-only suggestion that never
  applies itself (ADR 0088).
  Traceability: ADRs 0082/0088 →
  `migrations/versions/{0029_quick_add_note_types,0031_quick_add_materialized_defaults,0032_optional_basic_copy_back}.py`,
  `infrastructure/content/{models,repositories,mappers}.py`,
  `modules/content/{models,note_types,schemas,service,api}.py`,
  `infrastructure/import_export/{library,export_v2}.py`,
  `modules/import_export/library_json.py`,
  `apps/workbench/src/noteTypes/{quickAdd,OptionsForm}.ts(x)`,
  `apps/workbench/src/noteEditor/NoteTypeDialogs.tsx`,
  `apps/workbench/src/shell/fastAdd/`,
  `modules/retrieval/{schemas,suggestions,service}.py`,
  `tests/integration/content/{test_note_type_api,test_content_service}.py`,
  `tests/integration/{test_migration_0029,test_migration_0031,test_migration_0032}.py`,
  `tests/integration/transfer/test_transfer.py`,
  `apps/workbench/tests/{quickAdd,fastAdd,fastAddPreferences,fastAddSuggestions}.test.ts`,
  `tests/unit/retrieval/test_suggestions.py`, `tests/integration/retrieval/test_retrieval_api.py`,
  `e2e/{fast-add,zz-note-types-panel,notes-editor}.spec.ts`; docs
  `docs/architecture/{workbench,domain-model,database}.md`, `docs/help/note-types.md`,
  `docs/testing.md`.
  Evidence (2026-11-06): `pnpm ci:backend` passes 535 with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean), including migrations 0029/0031/0032 and the round-trip; `pnpm
  ci:frontend` passes with client 26, workbench 402, both typechecks, and the Vite build.
  On a copy of the development library (whose Basic was materialized before this
  feature), the upgrade applied 0030/0031 and marked the user's Basic copy and Cloze while
  leaving the other built-ins unmarked. On isolated ports 8020/5190,
  `e2e/fast-add.spec.ts` passes 13/13 (including the 100-neighbour request, the muted
  thin-index diagnostic, and clearing the tags field),
  `e2e/zz-note-types-panel.spec.ts` 2/2, and the Manage Options case in
  `e2e/notes-editor.spec.ts` passes. The full local Playwright suite was not re-run in
  this pass; the working tree also carries concurrent session-history changes.
- **Post-slice refinement (2026-11-05, session recycle bin — ADR 0081):** Session History
  gains History / Recycle bin views. **Delete** soft-deletes (`review_sessions.deleted_at`,
  schema 30) and pauses an active set first; deleted sessions are excluded from every
  normal read but keep their item rows, review logs, allowance tags, and statistics.
  **Restore** clears the flag without changing status. **Delete permanently** removes the
  session and its item rows but keeps review logs; the confirmation warns that
  ahead/filtered logs then count as normal. Library JSON schema 9 carries `deleted_at`.
  No automatic purge.
  Traceability: `migrations/versions/0030_session_soft_delete.py`,
  `infrastructure/sessions/{models,mappers,repositories}.py`,
  `modules/sessions/{models,ports,errors,service,api,schemas}.py`,
  `infrastructure/import_export/library.py`, `packages/api-client/src/client.ts`,
  `panels/history/{HistoryPanel,HistoryConfirmDialog}.tsx`,
  `panels/history/historyModel.ts`, `shell/events.ts`,
  `tests/integration/sessions/test_recycle_bin_api.py`,
  `e2e/history-recycle-bin.spec.ts`, `docs/decisions/0081-session-recycle-bin.md`.
  Evidence (2026-11-05): `pnpm ci:backend` passes 527 with 7 PostgreSQL skipped;
  `pnpm ci:frontend` passes (client 26, workbench 395, typechecks, Vite build); the
  history/recycle-bin Playwright specs pass 11/11 on alternate E2E ports, including a
  long-list scroll check; the documentation integrity test passes 5/5. PostgreSQL was
  not run in this pass.
- **Post-slice refinement (2026-11-05, session history lifecycle controls):** Session
  History is now the management surface for running and paused sets. Rows support single,
  Ctrl/Cmd-toggle, and Shift-range selection plus Arrow/Home/End/Page navigation,
  Ctrl/Cmd+A, Escape, Space, Enter/double-click resume, and Shift+F10/context-menu. A
  toolbar and a per-row menu offer **Resume** (one paused set; the running set pauses),
  **Pause** (the running set), and confirmed **End** (selected running/paused sets). End
  keeps the row and its counts; unreviewed cards stay in the collection. `session.paused`
  joins the event map so Review, History, and Start Session refresh from lifecycle
  events. No schema, OpenAPI, or generated-client change.
  Traceability: `shell/rowSelection.ts`, `shell/ContextMenu.tsx`, `shell/events.ts`,
  `panels/history/{HistoryPanel,HistoryEndDialog}.tsx`,
  `panels/history/historyModel.ts`, `panels/review/ReviewPanel.tsx`,
  `panels/browser/BrowserPanel.tsx`, `e2e/history-lifecycle.spec.ts`,
  `e2e/support/sessions.ts`, `tests/historyModel.test.ts`,
  `docs/architecture/workbench.md`.
  Evidence (2026-11-05): `pnpm ci:frontend` passes (client 26, workbench 373,
  typechecks, Vite build); `e2e/history-lifecycle.spec.ts` 5/5 and
  `e2e/decks-sidebar.spec.ts` 6/6 on alternate E2E ports; the documentation integrity
  test passes. No backend, schema, OpenAPI, or generated-client change was required.
- **Post-slice refinement (2026-11-06, session history panel-wide select-all):** Ctrl/Cmd+A
  in Session History now selects every loaded row while the panel is the active pane —
  from the grid, header, toolbar, or background, including a sidebar button that still has
  focus after opening the panel — instead of selecting the page text. The Dockview host
  passes an `active` flag to panels; the shortcut skips text entry, open menus, and modal
  dialogs and never moves focus. History and the Recycle bin share the behavior. No
  backend, schema, OpenAPI, or generated-client change.
  Traceability: `shell/Workbench.tsx`, `shell/types.ts`,
  `panels/history/{HistoryPanel.tsx,historyShortcuts.ts}`,
  `e2e/history-lifecycle.spec.ts`, `e2e/history-recycle-bin.spec.ts`,
  `tests/historyShortcuts.test.ts`, `docs/architecture/workbench.md`.
  Evidence (2026-11-06): `pnpm ci:frontend` passes (client + workbench typechecks/tests
  and Vite build; workbench 57 files / 474 tests);
  `e2e/history-lifecycle.spec.ts` 6/6 and `e2e/history-recycle-bin.spec.ts` 7/7 on
  alternate E2E ports (8110/5280).
- **Post-slice refinement (2026-11-05, browser search read model — ADRs 0076–0077):**
  Browse search no longer loads and decorates every card per request. Schema 27 adds
  folded/raw note text, sort projections, `note_search_fields`, and a Match case contract;
  schema 28 adds `browser_cards`, one row per actionable card, maintained transactionally
  from note, card, review, tag, deck, flag, suspension, burial, priority, definition, and
  note-type writes and rebuilt by raw restore or `rebuild_search_index`. The parsed grammar
  compiles to portable SQL; the Python evaluator remains the oracle and fallback
  (`FSRS_BROWSER_SEARCH_BACKEND=python`). Counts, exports/assistant selections, and session
  query scopes read the same projection. Browse aborts superseded requests, keeps the
  previous table visible while loading, exposes `aria-busy`, and adds a persisted **Match
  case** toggle shared with Quick Search.
  Traceability: ADRs 0076–0077 → `modules/content/{search,search_projection,service}.py`,
  `infrastructure/content/{search_sql,browser_index,repositories}.py`,
  `migrations/versions/{0027_browser_search_index,0028_browser_cards}.py`,
  `packages/api-client/src/client.ts`, `panels/{browse/BrowsePanel,quickSearch/QuickSearchPanel}.tsx`,
  `shell/matchCase.ts` → SQL/Python equivalence and maintenance suites,
  `test_migration_0027.py`, `scripts/benchmark_browser_search.py`, `docs/help/browse.md`,
  `docs/architecture/{workbench,database}.md`, `docs/testing.md`.
  Evidence (2026-11-05): `pnpm ci:backend` 509 passed/7 skipped; client 26, workbench
  337 tests, both typechecks, Vite build. SQL-vs-Python equivalence covers 47 queries ×
  15 sorts × both directions plus paging and the note/card/scope consumers. Benchmark
  (SQLite, ANALYZE, synthetic): 30k p95 ~0.19 s empty, ~0.25 s common text, ~0.08 s rare,
  ~0.21 s field, counts ~0.49 s; 100k p95 ~0.55 s empty, ~0.46 s common text, ~0.21 s
  rare, ~0.73 s field, counts ~0.45 s. The 250 ms 100k target is not met; the documented
  FTS5-trigram/pg_trgm escalation remains the next step when required. PostgreSQL and
  Playwright were not re-run in this pass.
- **Post-slice refinement (2026-11-05, search settings and semantic ranking — ADR 0080):**
  a profile-local `fsrs-cards.search.v1` module adds Settings → **Browser search** fields:
  semantic result notes (1–100, default 30), minimum similarity (0–90%, default off), cards
  per page (50/100/200), and index batch size (25–200). Quick Search's row count rises to
  1–10; it requests one extra row and, when that row exists, shows **More results are
  available in the Browser** with an Open in Browser action that preserves the query and
  semantic mode. Semantic mode now defaults to a new `sort=relevance` server order (valid
  only with ordered `note_ids`) and renders a **Match** column (`#1 · 87%`) per card; the
  **Scope** popover narrows candidates with the browser grammar (decks, tags, note types,
  state, flags, custom filter), and the retrieval endpoint accepts a larger limit and
  `min_score`. OpenAPI/client types regenerated; no schema migration or FSRS change.
  Traceability: `shell/{searchPreferences.ts,quickSearchPreferences.ts,browseSearchIntent.ts}`,
  `panels/settings/{BrowserSearchSettingsSection.tsx,QuickSearchSettingsSection.tsx}`,
  `panels/browse/BrowsePanel.tsx`, `panels/quickSearch/{QuickSearchPanel.tsx,retrievalAdapter.ts}`,
  `panels/related/RelatedNotesPanel.tsx`, `modules/retrieval/{schemas.py,service.py,api.py}`,
  `modules/content/{api.py,service.py,ports.py}`,
  `infrastructure/content/{search_sql.py,repositories.py}`,
  `packages/api-client/src/client.ts` → `tests/searchPreferences.test.ts`,
  `tests/quickSearchPreferences.test.ts`,
  `tests/integration/{retrieval/test_retrieval_api.py,content/test_browser_api.py,content/test_search_equivalence.py}`,
  `e2e/{browse.spec.ts,quick-search.spec.ts}`; docs `docs/architecture/workbench.md`,
  `docs/help/browse.md`, `docs/testing.md`, ADR 0080.
  Evidence (2026-11-05): workbench typecheck/build clean, Vitest 378/378, client 26/26,
  `e2e/browse.spec.ts` 10/10 and `e2e/quick-search.spec.ts` 6/6 on isolated ports
  8023/5193, targeted backend search/retrieval suites 32/32, documentation gate 5/5. The
  full backend run was 515 passed/7 skipped with 3 failures from the concurrently added
  migration 0029 not yet reflected in the migration/backup expectations; those files are
  outside this refinement.
- **Post-slice refinement (2026-11-05, Browse semantic mode — ADR 0072):** the Browse
  toolbar gains a sparkle **Semantic search** icon beside Live; Search and Clear stay text
  buttons and all four controls carry short tooltips. Semantic mode ranks notes through
  `POST /v1/retrieval/search` (up to 30) and projects the note ids onto the card table via
  the new optional `note_ids` filter on `GET /v1/browser/cards`, so columns, sorting,
  paging, selection, drag/drop, and the embedded editor are unchanged. The preference is
  profile-local under `fsrs-cards.browse.semantic-search.v1`; the icon is enabled only when
  retrieval status is available. While semantic mode is on the filter sidebar is inert
  (`aria-disabled`) with a short notice and save-search is disabled; a Decks-sidebar query
  intent turns semantic mode off first. An incomplete index shows `Semantic index: X/Y`
  with **Index now** batches. OpenAPI/client types regenerated; no schema migration or
  FSRS change.
  Traceability: `panels/browse/{BrowsePanel.tsx,semanticSearch.ts}`,
  `shell/searchIcons.tsx`, `modules/content/{api.py,service.py}`,
  `packages/api-client/src/client.ts` →
  `apps/api/tests/integration/content/test_browser_api.py`,
  `apps/workbench/tests/browse.test.ts`, `e2e/browse.spec.ts`; docs
  `docs/architecture/workbench.md`, `docs/help/browse.md`, ADR 0072.
  Evidence (2026-11-05): workbench typecheck clean, Vitest 334/334, client 23/23,
  backend 496 passed/7 skipped, `e2e/browse.spec.ts` 8/8 on isolated ports 8023/5193.
- **Post-slice refinement (2026-11-05, Browse Review set now):** the Browse row menu's
  first entry is **Review set now**. It starts a filtered set over the selected cards
  through the existing `POST /v1/sessions` filtered path and emits `session.started`, so
  the shell focuses Review on that block (ADR 0045); the set is real session state and
  therefore appears in Session History, where it can be resumed, if it is left. Suspended and buried cards are
  skipped by the backend, and a selection made only of them reports that there is nothing
  to review instead of starting an empty set. The entry is disabled with no selection or
  while a bulk action runs; the rest of the menu keeps ADR 0066's order. Frontend only; no
  schema, OpenAPI, migration, or layout change.
  Traceability: `panels/browse/{rowMenuModel.ts,BrowsePanel.tsx}` →
  `apps/workbench/tests/browseInteraction.test.ts`, `e2e/browse-interaction.spec.ts`; docs
  `docs/architecture/workbench.md` and `docs/help/browse.md`.
  Evidence (2026-11-05): workbench typecheck clean, Vitest 310/310, and
  `e2e/browse-interaction.spec.ts` 6/6 on isolated ports 8020/5190, including the new
  selection → Review set flow.
- **Post-slice refinement (2026-11-05, Fast Add capture and semantic suggestions —
  ADRs 0073–0075):** the activity-bar **+**, `Ctrl/Cmd+Alt+N`, and the command palette open
  a shell-owned Fast Add modal: two auto-growing question/answer textareas, a deck select,
  and comma-separated tags. Values map to the first compatible basic note type by field
  ordinal; the deck resolves from the active pane context → last Fast Add deck → root
  `Default` → first deck. `Ctrl/Cmd+Enter` (or Enter on Save/in tags) saves from anywhere,
  including a question with no answer; the dialog clears and refocuses the question for
  the next capture. Escape closes, restores the prior focus target, and keeps the draft in
  memory per profile. The full editor is still the Note Editor shortcut.
  `back` is now optional on all four built-in basic types for every write path (schema 26,
  `0026_optional_basic_back`); question-only notes create their normal cards. A new
  read-only `POST /v1/retrieval/suggest` embeds the draft and returns a score-weighted
  projection of neighbouring tags and decks (no note text). Fast Add shows suggested tags
  as included removable chips while the Tags field is untouched (opt-in once the user
  types), shows a suggested deck as a mouse-only **Use** hint, debounces 650 ms, keeps one
  request in flight, and hides suggestions below 5 indexed notes or 50% coverage.
  Traceability: ADR 0073–0075 →
  `apps/workbench/src/shell/fastAdd/`, `shell/{Workbench,ActivityBar}.tsx`,
  `modules/retrieval/{api,schemas,service,suggestions}.py`,
  `modules/content/note_types.py`, `migrations/versions/0026_optional_basic_back.py` →
  `apps/workbench/tests/fastAdd*.test.ts`, `e2e/fast-add.spec.ts`,
  `apps/api/tests/unit/retrieval/test_suggestions.py`,
  `apps/api/tests/integration/retrieval/test_retrieval_api.py`; docs
  `docs/architecture/{workbench,domain-model,database,assistant}.md`, `docs/testing.md`.
  Evidence (2026-11-05): `pnpm ci:backend` passes 496 with 7 PostgreSQL tests skipped
  (ruff and strict mypy clean), including the OpenAPI snapshot, migration round-trip,
  optional-answer create/update/import tests, and the suggestion unit/integration
  contracts. `pnpm ci:frontend` passes with 23 client tests, 334 workbench tests, both
  typechecks, and the Vite build. On isolated ports 8020/5190,
  `e2e/fast-add.spec.ts` passes 9/9 and the updated activity-bar entry and review-context
  shell flows pass. The full local Playwright run is 126/128; the two known shared-library
  scoped-session tests (`clicking a deck scopes…`, `a scoped session…`) fail in the shared
  run and pass alone, as in previous slices. (An earlier run also saw a one-off
  organize-mode multi-select flake that passed on retry.) PostgreSQL, hosted E2E,
  desktop/Rust, and packaging checks were not re-run; no auth, desktop, or packaging
  contract changed.
- **Post-slice refinement (2026-11-04, browser card drag updates — ADR 0063):** selected
  Browse rows can be dragged onto the filter sidebar. Dragging keeps the whole visible
  selection when the pressed row is part of it; an unselected row drags alone. **Flags**
  rows set that flag on every dragged card (**No flag** clears it); **Decks** rows move the
  affected notes to that exact deck; **Tags** rows add that exact tag to every affected
  note, leaving notes that already carry it unchanged and ignoring synthetic `::` parent
  rows. Today, Card State, Note Types, Saved Searches, section headers, and the rest of the
  panel reject the drop. Three all-or-nothing bulk commands landed
  (`POST /v1/cards/bulk/flag`, `/v1/notes/bulk/deck`, `/v1/notes/bulk/tags`), each one
  unit of work. Deck moves change only `notes.deck_id` and the cards' `preset_id`, never
  content hashes, revisions, or FSRS state; tag adds union the note's tags and bump the
  revision only when the canonical hash changes. The UI shows the usual inline message,
  emits `cards.changed`, clears the selection, and reloads. No schema or migration change
  (schema 24); the OpenAPI snapshot and generated client were regenerated.
  Traceability: ADR 0063 → `modules/content/{schemas,service,api}.py`,
  `packages/api-client/src/client.ts`, `panels/browse/{BrowsePanel.tsx,cardDrag.ts}`,
  `BrowsePanel.module.css` → `tests/integration/content/{test_content_service,test_content_api}.py`,
  `packages/api-client/tests/client.test.ts`, `apps/workbench/tests/browse.test.ts`, and
  `e2e/browse.spec.ts`; docs `docs/architecture/workbench.md` and `docs/help/browse.md`.
  Evidence (2026-11-04): `pnpm ci:backend` passes 418 with 7 PostgreSQL skipped; client
  typecheck with 22 tests; workbench typecheck with 255 tests and the Vite build
  (`pnpm ci:frontend`); the OpenAPI snapshot and documentation gates pass. On isolated
  ports 8010/5180, `e2e/browse.spec.ts` passes 5/5, including the unselected-row, flag,
  deck, tag-idempotence, and rejected-target drag flows. The full local suite ran 95
  tests: 93 passed, and only the two documented shared-library scoped-session tests
  failed in the shared run; both pass when run alone.
- **Post-slice refinement (2026-11-04, browse drag confirmation and undo/redo — ADR 0065):**
  drag drops now record their previous state and can be reversed. Forward bulk responses
  carry `changes` (only the items that changed); three atomic inverse commands
  (`/v1/cards/bulk/flag/restore`, `/v1/notes/bulk/deck/restore`,
  `/v1/notes/bulk/tags/remove`) undo a drop, and redo reissues the forward command over
  the changed items. Flag writes report only cards whose flag differed; tag undo uses the
  stored tag ids, removes only the tags the drag added, and recomputes the hash while
  revisions stay monotonic; deck undo validates the previous deck (a deleted deck fails
  with 404) and retargets cards to that deck's current preset. The Browse panel keeps a
  50-entry in-memory undo/redo history for drag updates, with toolbar Undo/Redo buttons,
  inline Undo/Redo links in the success message, and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and
  Ctrl/Cmd+Y while the table has focus. Settings → **Drag and drop** adds
  per-browser-profile confirmation toggles (deck moves on, tags/flags off) and a shared
  minimum card count (10 by default); drops that change nothing skip the request.
  Confirmation dialogs show exact card/note counts and the full deck path and can be
  cancelled. No schema or migration change (schema 25); the OpenAPI snapshot and generated
  client were regenerated.
  Traceability: ADR 0065 (amends 0063) → `modules/content/{schemas,service,api}.py`,
  `infrastructure/content/{ports,repositories}.py`, `packages/api-client/src/client.ts`,
  `panels/browse/{BrowsePanel.tsx,cardDrag.ts,dragHistory.ts}`,
  `shell/dragConfirm.ts`, `panels/settings/SettingsPanel.tsx`,
  `BrowsePanel.module.css` → backend content tests, client tests,
  `apps/workbench/tests/browse.test.ts`, and `e2e/browse.spec.ts`; docs
  `docs/architecture/workbench.md` and `docs/help/browse.md`.
  Evidence (2026-11-04): content service/API tests pass (including mixed prior flags,
  heterogeneous deck restore, deleted-deck 404, tag hash/revision monotonicity, duplicate
  conflicts, and user scoping); client typecheck and 22 tests; workbench typecheck with
  281 tests; the Vite build; and `e2e/browse.spec.ts` 6/6 on isolated ports 8012/5182,
  including confirmation Cancel/Continue, deck undo/redo, mixed-flag undo/redo, tag
  undo/redo, keyboard history, and the reload reset. The full local suite ran 103 tests:
  101 passed, and only the two documented shared-library scoped-session tests failed in the
  shared run; both pass when run alone.
- **Post-slice refinements (2026-11-03, MC editor field layout):** Multiple Choice choice
  slots render as ordinary stacked fields like every other note type, and the editor hides
  the derived `correct` field. Each field header now starts with a correct-answer radio
  before the count/clear/source buttons: it is active on choice slots (one group for the
  single-answer default, independent click-to-clear toggles for a multi-answer clone) and
  disabled on every non-choice field. Clearing a choice unmarks it. The Front and Back
  preview blocks each scroll inside their split share, so a long question no longer pushes
  the Back block out of the pane. Save stays clickable when the draft is invalid and reports
  the reason (for example “Choose a deck before saving.” or the Multiple Choice validation
  message) instead of silently doing nothing. No schema or API change.
- **Post-slice refinements (2026-11-03, template-driven Multiple Choice — ADR 0050):**
  field-based Multiple Choice templates accept two virtual tokens, `{{choices}}` and
  `{{correct_answers}}`, computed from the note's choice fields and never stored. The
  built-in template becomes `{{front}}\n{{choices}}` on the front and
  `{{front}}\n{{choices}}\n{{correct_answers}}` on the back; the server stops overwriting the
  template answer, and card content carries ordered `text`/`choices`/`correct_answers`
  segments for the client. Review selects a choice as a reminder and **Show answer** submits
  the selection and reveals the back with green/red rows, `{{correct_answers}}`, and the
  verdict; letters use `a)`. Previews use authored order. A front without `{{choices}}`
  becomes a self-graded free-recall card: no presentation, the back builds a
  `Correct answer(s):` key with local letters in authored order, and rating records no
  correctness. The Cards window offers the generated tokens and a factory-template restore;
  CSV exports choice cells as `a) text` (Correct column unchanged) and import accepts `a)`
  and legacy `a.`. Migration `0019_mc_template_tokens` updates the seeded template and
  untouched copies (schema 19); no note or presentation data is converted. Covered by
  rendering/validation/migration/CSV backend tests, segment/preview Vitest cases, and the
  `aa-multiple-choice-template` Playwright spec. The full local Playwright suite passes
  (80 tests); the deck and Browse-filter drag specs now dispatch HTML5 drag events directly
  so they no longer depend on both endpoints being on screen in a large shared library.
  Choice rows render as one line (radio, letter, text; long text wraps under itself) on the
  card background with a paragraph gap before the first choice, inherit the card font size
  and family, and can be restyled through the template CSS (`ul`/`label`). The default
  question text is 14pt, and the Preview window's Show answer reveals the back without
  requiring a selection.
- **Post-slice refinements (2026-11-04, Quick Search and deck typography):** deck names
  and pinned names now use the action-row typography (13px regular secondary) and the
  duplicate clickable **Decks** table title is retired; the header keeps only the
  New/Learn/Due labels and the All decks action remains the whole-collection control.
  The sidebar Search action now focuses or opens a new middle-pane **Quick Search** panel
  (no Browser filter tree) with a wide search box, Browser-grammar type-ahead, and a
  configurable 2-row default (1–4) showing only the main/sort and back fields. Click
  selects, Shift+click/Shift+Arrow selects a block, and Enter or right-click **Review**
  starts a filtered session over the selected cards; semantic results are note-level and
  are resolved to card ids through `getNote` before Review. Sessions stay durable: an
  unfinished block remains active in the Review panel or can be resumed from Session History. Hovering a
  result for the configured delay (500 ms default, 0 off) shows a temporary front-card
  thumbnail over the rows, right-aligned to the search box's right border (300 px default,
  200–400), rendered through the shared preview pipeline and dismissed on leave. The semantic icon wires to ADR 0061's retrieval API, enabled only
  when status is available, with an Index-now batch loop for incomplete indexes. A new
  **Quick search tool** Settings section persists rows/delay/thumbnail/semantic in
  `fsrs-cards.quick-search.v1`; no backend settings, schema, or migration change.
  New ADR 0064. A dedicated sessions list, automatic retrieval-index maintenance, and
  additional preview-size controls are deferred.
- **Post-slice refinements (2026-11-04, Decks sidebar Study Mode and sections):** the
  Decks activity sidebar is now a Study Mode header, a ChatGPT-style action list, and four
  sections in a vertical resizable accordion. The header shows the active mode (SRS
  optimized by default; Exam optimized once `GET /v1/plans/latest` returns a plan) and
  opens a STUDY MODE menu; the choice persists under `fsrs-cards.study-mode.v1`. Exam mode
  is dormant — it changes no queue or scheduling (ADR 0056; plan-first remains ADR 0020 /
  G-001/G-002). Actions are All decks, Browser, Search, and a disabled placeholder;
  Browser/Search use a new take-once `browse.searchRequested`/`browse.searchIntent` route
  that focuses or opens the Browser and can focus its search box. The shared Overview
  event is now `overview.scopeRequested` (empty = All Decks; a query = a filtered
  summary), and the old deck-only `overview.deckRequested` is retired. Sections are
  Pinned and Decks (mandatory) plus Tags and Today (on by default); Pinned starts
  collapsed, Decks expanded, Tags/Today collapsed. Every header has a rotating `>` and a
  hover-revealed menu icon: Pinned's ⋯ menu offers Undo/Redo for pin changes (session
  history, also on pinned row menus), while other sections keep a disabled placeholder.
  Expanded bodies share the stack, scroll internally, and are
  resized by splitters between adjacent expanded sections; one expanded section fills the
  stack, at least one stays open, Today is capped at 40% (min 20%) with another section
  open, and Tags at 65% while Decks is expanded. Collapsed states and fractions persist
  under `fsrs-cards.deck-sidebar.sections.v1`; organize mode hides and restores Pinned.
  Row action menus are right-click context menus portaled at the pointer; deck rows no
  longer carry a cog.
  Tags builds the `::` tree from `GET /v1/tags` (note counts); clicking a tag scopes the
  Overview to the Browser-grammar query `tag:<path>` (descendants included), highlights
  the row, hides Add, and its Study Now starts a filtered session with New cards included.
  Today reuses the Browse buckets and `GET /v1/browser/counts`; clicking a row scopes the
  Overview to the bucket query with a `Today: <bucket>` title, highlights the row, and its
  Study Now starts a filtered session. All due, Due today, and Overdue partition active
  cards by study day (`all_due = due_today + overdue`); Added, Edited, and Studied cover
  today and the previous study day.
  Deck, pinned, tag, and Today row context menus offer **Open in Browser** with
  `deck:<path>`, `tag:<path>`, or the bucket query respectively. Backend:
  `GET /v1/stats/overview` accepts `query`;
  `CardFilter.query`, `SessionScope.query`, and `ScopeSchema.query` are resolved by
  `search_card_ids` and intersected with the active scope (ADR 0057/0067). Section on/off
  menus, additional Browse-derived sections, section reordering, and generic query
  summaries remain deferred. Frontend plus additive API; no schema migration and no layout
  version change.
- **Post-slice refinement (2026-11-05, sidebar-only activity icons):** activity icons now
  only select a sidebar or collapse/expand it; they never open, focus, replace, or
  re-scope a middle pane. The active icon keeps `aria-current="page"`/its highlight while
  collapsed, and `aria-expanded` reports visibility. Decks no longer resets the Overview
  scope; Review no longer resets its scope; the Notes shortcut uses `aria-pressed`.
  `openPanelOfType` focuses a live same-type panel or adds one, used by the sidebar's
  **Open <panel> panel** actions (Decks gets **Open Overview panel** in its `⋯` menu) and
  singleton palette commands (relabelled Open). The audit found the pre-existing
  `deck-summary` orphan and wires **Open deck summary** into the deck context menu via
  `deck.summaryRequested`. No schema/layout-version or API change; ADR 0071 partially
  supersedes ADR 0038's re-open clause. Tests: `activity.test.ts`, `layout.test.ts`,
  `e2e/support/activity.ts`, and the migrated Playwright specs.
- **Post-slice refinement (2026-11-06, sidebar minimum):** the primary sidebar's minimum
  width is now 160px (default remains 350px). Below 230px the deck table already hides all
  count columns, so the floor shows deck names only; long names truncate with their
  tooltips. Lowering the minimum is backward compatible and needs no layout-version or
  migration change. Updated `MIN_SIDEBAR_WIDTH`, the sidebar-width Playwright test, and
  the architecture/product docs.
- **Post-slice refinement (2026-11-05, one due definition):** the Review header, deck
  table, Overview counters, and Today buckets now share the study-day availability rule
  (ADR 0087). REVIEW cards are due for their whole study day (`due < next study-day
  start`), and that bound drives normal/weighted/stream composition, reconciliation's
  `not_due` check, `GET /v1/decks/counts`, and the Overview's Learning/Review/Due/Total.
  LEARNING/RELEARNING stay minute-level. The Review header's due figure is learning +
  review, so new cards are no longer counted as due. Backend session/stream/deck/overview
  tests plus the review-stream Vitest case cover a review card due later today; no schema,
  OpenAPI, generated-client, or `fsrs_core` change.
- **Post-slice refinement (2026-11-04, labelled MC answer and explanation):** the phrase
  introducing the correct letters is now ordinary template text, not generated output. The
  built-in back is `{{front}}\n{{choices}}\nCorrect answer(s): {{correct_answers}}\n{{explanation}}`;
  `{{correct_answers}}` emits letters only, comma-separated with no connecting word
  (`c)`, `c), d)`, `a), b), e)`), so the label can be translated or deleted. Text and the
  answer segment render inline under a `pre-wrap` block, keeping
  `Correct answer(s): c)` on one line. Free-recall mode keeps the template label and
  places the generated key rows on the following lines when the label is inline. The
  built-in type gains one optional `explanation` text field after the eight choice slots,
  rendered below the answer line and exported like any other field. The Cards window shows
  a **Generated** chip row (`{{choices}}`; `{{correct_answers}}` on the back) that inserts
  or removes each token and marks the ones in use. Migration `0022_mc_explanation` updates
  the shared built-in only (idempotent; clones and customized templates untouched) and
  bumps the schema to 22; notes are not backfilled, so content hashes stay valid. Covered
  by migration/rendering/content/CSV backend tests, segment/preview Vitest cases, and the
  updated `aa-multiple-choice-template` Playwright spec.
- **Post-slice refinements (2026-11-01):** note-type management (ADR 0030), the canonical
  note/note-type/template/card-type/card vocabulary (ADR 0031), editable fields (ADR
  0032) and card templates (ADR 0033); planner window
  sync and strict blackout,
  workbench header and secondary-sidebar controls, hierarchical Decks activity with
  organize-mode nest/out/between-sibling reorder, isolated local E2E, CSV row
  validation, the Anki-style card browser (ADR 0036), the ChatGPT-style assistant panel
  with persisted local conversation history (ADR 0037), provider-side web search on all
  three providers (ADR 0044), the tab-free single-pane workspace with splits and detached
  windows (ADR 0038), the browser's embedded card editor (ADR 0039), and an optional
  type-ahead **Live** search mode in the card browser. The dated sections below carry the
  evidence.
- **Post-slice refinements (2026-11-04, pinned decks and narrow sidebar):** the Decks
  sidebar gains a **PINNED DECKS** section above the table. Decks are pinned explicitly
  from a row's ⋯ menu (**Pin deck** / **Unpin deck**) and stored in pin order in this
  browser profile under `fsrs-cards.deck-pins.v1`; deleted decks are pruned. The section
  starts collapsed and cycles collapsed → compact (first three pins plus `more…`) → fully
  expanded when its title is clicked, restoring the last state on reload. With no pins the
  title stays and shows a hint. Pinned rows use the leaf name with the full `::` path as
  the tooltip, keep the rolled-up counts and Overview/selection behavior, and unpin from
  their pin icon. The primary sidebar's minimum width drops from 350px to 220px; the table
  hides count columns by width in a fixed order — Learn below 320px, New below 275px, Due
  below 230px — so only deck names survive at the minimum. A column the user switched on
  but that does not fit reads `On · hidden` in the ⋯ menu and `(hidden)` in the cog's
  Column options. Frontend only; no schema or API change.
- **Post-slice refinements (2026-11-03, deck table header):** the Decks sidebar's
  **Decks** table header is now a button. It clears any selected deck row (the tree's
  open/collapsed state is untouched) and returns the Overview panel to the
  whole-collection summary; it reads as active while no deck is selected. The Overview's
  small **← All Decks** shortcut keeps navigating back and now deselects the row too, so
  both controls behave the same. The Overview header also carries an **Add** button beside
  Study Now: it opens the Notes editor in the central workspace on a new note, preselecting
  the Overview's deck (or none for All Decks) through the new `note.addRequested` event.
  The workbench header adds **Previous pane** / **Next pane** breadcrumb arrows beside the
  sidebar toggles, walking a bounded (40-entry) history of pane instances so replaced
  panes can be restored; the Notes editor's Cancel becomes **Close**, warns with
  **Discard and close** / **Keep editing** when the draft is dirty, and closes to the
  previous pane through `pane.closeRequested` (restoring it when another panel replaced
  it). A circular **+** (**Add note**) on the fixed activity bar opens the Notes editor
  with a context deck: the Overview's selected deck (none for All Decks) or the Review
  pane's current card deck (published via `shell/reviewCardScope.ts`); every other pane
  shows a status-bar warning and opens nothing. The editor's **Delete note** moved from the
  bottom row to the top bar immediately left of the pane-layout toggle, and the Preview window now
  replicates the review card exactly (kicker, ruled answer, bottom bar with centered Show
  answer or the four ratings plus the ⋯ button). Covered by the overview and shell
  Playwright specs. No schema or API change.
- **Post-slice refinements (2026-11-02, UX pass):** the Fields window redesigned as a
  floating, corner-resizable, detachable two-pane editor with a draggable splitter,
  ☰ Organize-fields drag reordering, note-type-wide font/size, a three-line Description
  box, and a bordered checkbox Options list; the Note Types panel's list actions moved
  into a ☰ menu with its type summary at the tab bar's right; the browser's embedded
  editor reduced to one compact top bar (`Note/Card/Deck/New`) with collapsed formatting
  tools on a grab bar and Editor/Dock/Hide/swap controls in its top bar; the Start-a-session
  settings distributed as a responsive card grid; the Browse sidebar's Decks and Tags
  filters rendered as collapsible `::` trees with hairline section separators; and deck
  rename accepts full `Parent::Child` paths. No schema change (schema 16).
- **Post-slice refinements (2026-11-02, review shortcuts and editor actions):** rating
  keys bind Again/Hard/Good/Easy to one distinct single character each, defaulting to
  Anki's 1/2/3/4, edited in Settings under **Review shortcuts**, and stored per profile in
  the new `review_rating_keys` table (migration `0017_review_rating_keys`, schema 17);
  Space and Enter also submit Good on the answer side. The Notes editor's bottom row reads
  Open…/New with Preview moved to the end of the Tags row, and its vertical split handle is
  3px.
- **Post-slice refinements (2026-11-02, sidebar section order):** the Browse filter
  sidebar keeps Saved Searches and Today pinned at the top while the Flags, Card State,
  Decks, Note Types, and Tags titles become drag-reorderable (drop above/below a title
  bar's midpoint inserts before/after; Alt+↑/↓ moves the focused section). Only the five
  top-level sections move — clicks, modifiers, and the deck/tag trees inside them are
  unchanged. The order is stored in this browser profile under
  `fsrs-cards.browse.section-order.v1`; no schema or API change.
- **Post-slice refinements (2026-11-02, graphics statistics):** a new **Graphics
  statistics** activity and `graphics-statistics` panel show Anki-style graphs from
  `GET /v1/stats/graphics`; its thirteen graphs are grouped into six tabs (Calendar,
  Workload, Collection, Retention, Card Memory, Review Habits) and can be reordered inside
  each tab. Settings → Statistics chooses which graphs are visible (stored per browser
  profile). The old textual Statistics panel is unchanged.
- **Post-slice refinements (2026-11-02, deck overview widgets):** the Decks activity now
  opens the primary sidebar and an **Overview** panel together. The panel is a centered
  column sized just past the review calendar's natural width, not the full pane. Its header
  row aligns with the summary border (OVERVIEW left, Study Now right); the **All Decks**
  summary card spans the column while its content keeps the Deck Summary's 420px layout
  (New/Learning/Review, Mature/Young, Learned/Unseen, Total with percentages, Done in/on);
  below it, the study widget and the Review Heatmap-style one-year grid share the same
  column width. The study widget shows today's studied cards and time, cards per minute,
  estimated minutes remaining, New/Learn/Reviews/Due/Total, total and past-week study
  time; the heatmap shows daily average, days learned, and longest/current streaks. The
  figures come from the read-only `GET /v1/stats/overview`. Clicking a deck
  re-scopes the same Overview window to that deck: its title becomes a ` > ` breadcrumb
  (deep paths use `Country > Estate > County > … > Ward`), and the counts, study widget,
  heatmap, done estimate, and Study Now queue all follow the deck subtree. **← All Decks**
  returns to the collection. No schema change (schema 17).
- **Post-slice refinements (2026-11-02, activity bar):** the Library activity icon is
  removed from the fixed activity bar because it opened the same Notes pane as the
  divider-separated Note Editor shortcut. That shortcut's tooltip reads **Note Editor**,
  and while the Notes pane is the active one it shows the same accent left border as an
  active activity. The command palette remains the other way to open the Notes pane. The
  workbench layout schema moves to version 9;
  a saved layout whose activity was Library migrates to Home. No backend or database
  change.
- **Decision accepted (2026-11-02, ADR 0045), Slice 13 delivered (2026-11-03), and Slice 15
  delivered (2026-11-03):**
  ordinary review is the sessionless **review stream**; bounded blocks are composable sets
  over a scope, optional weights, an optional ahead axis, and an optional target. Slices 13
  and 15 ship the stream, the optional `session_id`, sessionless presentations, the `normal`
  statistics residual, deck-scoped Study Now, composable set configuration replacing the
  `mode` enum, filtered + weighted allocation, pause-instead-of-abandon with several paused
  sets, reconciliation on open/resume, and progress as remaining. Slice 15 needs no schema
  migration (schema 18); the session settings JSON schema moves to 2.
- **Verification (2026-11-02, deck overview widgets):** backend 290 passed / 7 PostgreSQL
  skipped including new scoped/unknown-deck overview tests, `ruff`/strict `mypy` clean,
  client typecheck and 19 tests, workbench typecheck and 153 Vitest tests, the Vite build,
  `cargo check`, and the full local Playwright suite 63/63 on an isolated temporary library,
  including the single-click scoped Overview, breadcrumb titles, organize-only Shift/Ctrl
  selection, menu-only organize entry with selection clearing, block drag, undo, expansion
  persistence across activity switches/reloads, All Decks reset, and deck-scoped Study Now
  flows. The Tauri config guard test asserts
  `dragDropEnabled: false`; real WebView2 drag requires a desktop restart after the config
  change.
- **Verification (2026-11-02, sidebar section order):** workbench typecheck clean and
  Vitest 129/129; `e2e/browse.spec.ts` 3/3 on an isolated temporary library, including a
  new drag-reorder + reload-persistence test; the Vite build passes. Backend, PostgreSQL,
  auth E2E, and desktop/Rust checks were not affected or re-run.
- **Verification (2026-11-02, review shortcuts):** `ruff` and strict `mypy` clean; backend
  283 passed and 7 PostgreSQL skipped, including migration round-trip and the new settings
  tests; client typecheck with 19 tests; workbench typecheck with 112 tests; the Vite build
  passes; the full local Playwright suite passes 51/51 on an isolated temporary library,
  including the new `review-shortcuts.spec.ts`. The auth Playwright suite, PostgreSQL
  suite, and desktop/Rust checks were not re-run.
- **Baseline:** commits `6530202` (v1), `6af75f3` (desktop packaging), `ecb673c` (hosted
  identity), `dcfff77` (import-review flow and desktop backups), and `aa154bc`
  (count-based blackout and date-or-number start); the governance/CI documentation and the
  2026-11-01 refinements are in this commit.
- **Current verification (2026-11-01, card types window, per-template CSS, review empty
  state, sidebar refinements):** backend `ruff`/`mypy` clean with 281 tests passed and 7
  PostgreSQL skipped; client typecheck with 19 tests; workbench typecheck, 104 tests, and
  the Vite build pass. The full local Playwright suite passes 51/51 on an isolated
  temporary library (an earlier run had one timing flake in `import-review.spec.ts` that
  passed on rerun). Schema 16, no migration. The auth Playwright suite, PostgreSQL suite,
  and desktop/Rust checks were not re-run.
- **Prior verification (2026-11-01, single-pane workspace and browser card editor):** 277
  backend tests passed and 7 PostgreSQL skipped; `ruff` and strict `mypy` pass. 19
  api-client tests, 102 workbench tests, both typechecks, and the Vite build pass. The
  workspace/browser Playwright set passes 43/43 on an isolated temporary library,
  including replacement, split, close, a detached popout window, the browser editor's
  load/collapse/dock-right (stacked preview) behavior, and its detach into a Notes split.
  The full-suite run also exercised assistant and card-actions specs that were being
  changed in a parallel session; those two specs were failing there at the time of this
  run. The migration round-trip is unchanged (no schema change, schema 16). The auth
  Playwright suite, PostgreSQL suite, and desktop/Rust checks were not re-run.
- **Prior verification (2026-11-01, card browser):** 277 backend tests passed and 7
  PostgreSQL skipped; 19 api-client tests, 83 workbench tests; 44/44 local Playwright
  tests. No schema change (schema 16).
- **Prior verification (2026-11-01, note types, editable fields/templates, conversion,
  Note Types panel):** 256 backend tests collected, 249 passed and 7 PostgreSQL skipped;
  18 api-client tests, 72 workbench tests; 38/38 local Playwright tests. Migration
  round-trip (schema 16) passed.
- **Verification at this baseline (2026-10-31):** 201 backend tests passed and 7 PostgreSQL
  tests skipped without `TEST_POSTGRES_URL`; the gated PostgreSQL suite passes 7 tests.
  11 api-client tests, 31 workbench tests, 12 local-mode Playwright tests (including
  import→review and backup-list/create), and 5 Rust unit tests pass. Migration round-trip
  (`upgrade → downgrade base → upgrade`, schema 8), `ruff`, `mypy`, `tsc`, Vite build,
  `cargo check`, the frozen sidecar smoke (schema 8, backup API), an NSIS installer
  build/install/launch, and a packaged restore/rollback drill were verified.
- **Fast re-run (2026-11-01, commit `dcfff77`):** 208 backend tests passed and 7 PostgreSQL
  tests skipped; ruff, strict mypy, and the migration round-trip passed; 12 api-client
  tests, 31 workbench tests, both typechecks, and the Vite build passed. Playwright,
  PostgreSQL, Rust, desktop packaging, and the restore drill were not re-run.

## Browse menu bar and detached-pane overlays (ADR 0078)

- **Status:** complete; frontend only, no schema, OpenAPI, or layout change.
- **Delivered:** the Browse toolbar starts with a **☰ Browse** menu button that opens a
  two-pane popover inside the pane: the seven Anki-style menus (Edit, View, Notes, Cards,
  Go, Assistant, Help) on the left and their state-aware actions on the right, with
  submenus (Saved Searches, Sort By, Columns, Editor Layout, Export, Flag, Priority,
  Retention) and a Back row. It is absolutely positioned in the panel and never portaled,
  so a detached popout keeps it. Unimplemented Anki commands (Select Notes, Create Filtered
  Deck, Cards/Notes mode, Full Screen, Zoom, Clear Unused Tags, Change Note Type, Find
  Duplicates, Find & Replace, Grade Now, Reposition) are disabled with a `soon` hint and a
  tooltip reason. Newly built: Invert Selection, Add/Remove Tags dialogs, Change Deck
  dialog, Priority and Retention submenus, Manage Note Types and other panel jumps,
  Toggle Sidebar, Close Pane, a Keyboard Shortcuts dialog, and Alt-safe shortcuts
  (Ctrl+Alt+1–6 flags, K mark, T/Shift+T tags, D deck, J suspend, B bury, I info,
  H help). `shell/portalTarget.ts` makes the row menu, floating editor window, shared
  context menu, and confirmations use the owning window, so overlays stay in a detached
  pane; `pane.openRequested` and `palette.openRequested` were added for panel jumps and the
  command palette.
- **Traceability:** ADR 0078 → `panels/browse/{BrowseMenuBar,BrowseMenuDialogs,BrowseShortcutsDialog}.*`,
  `panels/browse/{browseMenuModel,browseShortcuts,browseViewPrefs}.ts`,
  `shell/portalTarget.ts`, `shell/{events,Workbench}.ts(x)` → tests
  `tests/browseMenuModel.test.ts`, `e2e/browse-menu.spec.ts`, and help
  `docs/help/browse.md`.
- **Verification (2026-11-05):** `pnpm ci:frontend` passes (26 api-client tests, 361
  workbench tests across 48 files, both typechecks, build). `e2e/browse-menu.spec.ts`
  passes 8/8 including the detached popout, and the three Browse specs together pass 22/22.
  The full local Playwright run passed 138 tests and failed three
  (`Settings creates and revokes an external assistant token` and the two scoped-session
  flows), all of which pass when re-run in isolation; the session pair is the
  shared-library flakiness already recorded in this roadmap, and the settings one is a
  neighbouring feature's suite, not the Browse change. The documentation test passes 5/5.
- **Following task:** implement the planned items once their backends exist (notes-mode
  projection, duplicate search, bulk find-and-replace, new-card repositioning, grade-now).

## Browser row keyboard navigation and context menu (ADR 0066)

- **Status:** complete; frontend only, no schema, OpenAPI, or layout change.
- **Delivered:** the Browse table is an ARIA grid with a single roving tab stop. One
  keydown handler implements Up/Down (select), Shift+Up/Down (extend from the anchor),
  Ctrl/Cmd+Up/Down (focus only), Home/End, PageUp/PageDown by the visible page step, Space
  (toggle), Enter (open in the embedded editor), Escape (clear), Ctrl/Cmd+A (select page),
  Delete (delete with confirmation), and Shift+F10 / Menu (row menu). Keyboard selection
  debounces the embedded editor swap by 250 ms so arrow browsing does not remount it, and
  modifier-clicks never start a drag, fixing Ctrl-click on separated rows. Right-click opens
  a portaled, viewport-clamped row menu with sections Open / Cards / Notes / Output /
  Delete: edit (embedded and Notes panel), suspend, unsuspend, bury, unbury, reset, set due
  date, flag submenu with the shared flag checked, card info, mark/unmark, create copy,
  export submenu, related notes, ask assistant, and delete. Inapplicable entries are
  disabled with hints; submenus are in-menu views; arrows/Home/End/Right/Left/Enter/Escape
  navigate; Escape or an in-browser action restores focus to the row. Pure logic lives in
  `browseNavigation.ts` and `rowMenuModel.ts`.
- **Traceability:** ADR 0066 → `panels/browse/{BrowsePanel,BrowseRowMenu,BrowseCardInfoDialog}.*`,
  `panels/browse/{browseNavigation,rowMenuModel}.ts`, `BrowsePanel.module.css` → tests
  `tests/browseInteraction.test.ts`, `e2e/browse-interaction.spec.ts`, and help
  `docs/help/browse.md`.
- **Verification (2026-11-04):** `pnpm ci:frontend` passes (22 api-client tests, 301
  workbench tests, both typechecks, build). The new Playwright spec passes 5/5, existing
  `browse.spec.ts` and `import-review.spec.ts` pass 7/7, and the full local suite ran 108
  passed with 2 failures in `graphics-statistics.spec.ts` whose API seeding (`seedReviewedCard`
  review submission) fails before the UI is involved — outside this change.
  `tests/architecture/test_documentation.py` passes 5/5.
- **Following task:** none required; optional follow-ups are cross-page range selection and
  an explicit "move to deck" entry in the row menu.

## Review stream, sets, and sessions (ADR 0045)

- **Status:** Slice 13 and Slice 15 implemented in the working tree (2026-11-03). No
  database migration; schema remains 18.
- **Decision:** ADR 0045 separates ordinary review from bounded blocks. The **stream** is
  sessionless and recomputed on every load. A **set** is a reusable selection — scope ×
  weights × ahead × target — and holds no progress. A **session** is one run over a set: a
  bounded block of repetitions with a target, a membership snapshot, and reconciliation
  against current card state. Sets may span decks; a card cannot be moved into a deck to
  represent one.
- **Why:** the current session object serves both jobs and forces a Start/End ritual, a
  frozen queue (`queue_as_of`), an empty-session refusal, destructive filtering, and a
  required session on every review submission. Weighted, filtered, ahead, and plan-shaped
  review genuinely are bounded blocks; ordinary review is not.

### Slice 13 — Review stream

- **Objective:** ordinary review works without creating or ending anything.
- **Requirement IDs / ADRs:** `REQ-SESS-010`, `REQ-SESS-011`; ADR 0045 (supersedes the
  review lifecycle of ADR 0014).
- **Dependencies:** none; can land before Slice 15.
- **Affected modules/interfaces:** `modules/sessions` (read-only queue composition —
  factor the candidate builder out of `_plan`), `modules/reviews` (`session_id` optional
  on `SubmitReviewCommand`), `modules/sessions/api.py` or a new read-only router,
  `packages/api-client`, `panels/review/ReviewPanel.tsx`.
- **In scope:** `GET /v1/review/queue` returning learning/review/new candidates under the
  per-preset limits and the existing ordering; nullable `session_id` on submit; no session
  item and no tag for stream reviews; the Review panel shows the stream by default with a
  "nothing due" empty state; ordinary Review and Study Now stop creating `mode = normal`
  sessions. The Start Session launcher keeps normal/filtered/weighted/ahead modes as the
  explicit block entry until Slice 15; that carve-out is deliberate.
- **Out of scope:** sets, pause/resume changes, reconciliation, plan-day sessions.
- **Acceptance criteria:** at the same instant, the stream queue contains exactly the
  normal-session candidate set; a review submitted without a session succeeds, claims its
  daily slot, and leaves no session item; a session review still requires a planned item;
  the stream refreshes on load and does not persist a queue; an empty library shows "nothing
  due" rather than a failed start.
- **Tests:** unit — stream candidate selection equals the normal `_plan` candidates;
  integration — submit with and without `session_id`, daily-slot claim, no item written;
  OpenAPI snapshot and generated client; Vitest for the panel's empty/loading/error states;
  Playwright — review a due card with no session, reload, and confirm the queue recomputes.
- **Verification commands:** `pnpm ci:backend`, `pnpm openapi:export`,
  `pnpm client:generate`, `pnpm client:typecheck`, `pnpm client:test`,
  `pnpm workbench:typecheck`, `pnpm workbench:test`, `pnpm workbench:build`,
  `pnpm workbench:e2e`.
- **Documentation/migration updates:** `docs/architecture/scheduling.md`,
  `docs/architecture/workbench.md`, `CLAUDE.md` (session/stream invariant), OpenAPI
  snapshot. No schema migration.
- **Delivered:** `SessionService._plan` was split into `_plan_inputs` and `_due_candidates`
  without behavior change; `stream_candidates` and `stream_queue` add the read-only queue,
  ordered by `stream_seed(user, study_day)` (BLAKE2b, 62-bit). `GET /v1/review/queue`
  accepts `deck_id` and `include_new` and returns items with rendered content plus
  learning/review/new counts. `SubmitReviewCommand.session_id` is nullable; the stream
  branch validates active content and suspension, links a presentation atomically through
  the existing commit hook, is idempotent by `review_log_id`, skips items/staleness, keeps
  the leech action, and returns `session: null`. Presentation serving accepts a null
  session. Untagged log activity is added to the statistics `normal` kind. The workbench
  Review panel renders the stream, counts, a deck scope chip, a "Nothing is due" empty
  state, and a stable per-card `review_log_id`; Study Now emits
  `review.scopeRequested` instead of starting a session. `reviewScope.ts` stores the scope
  in memory so a panel created by the event still sees it. The OpenAPI snapshot and
  generated client were regenerated; `getReviewQueue` was added.
- **Evidence (2026-11-03):** `pnpm ci:backend` passed 309 tests with 7 PostgreSQL skipped
  (ruff and strict mypy clean), including the refreshed OpenAPI snapshot, the new stream
  queue/review/API tests, and the unchanged session/weighted/ahead/transfer tests; the
  migration round-trip passed on a temporary library (no migration change, schema 17);
  `pnpm client:typecheck` and 21 client tests; `pnpm workbench:typecheck`, 160 Vitest
  tests, and the Vite build; the full local Playwright suite 68/68 on an isolated temporary
  library, including the new
  `review-stream.spec.ts` (stream review and reload, deck scoping, sessionless multiple
  choice, paused-session resume, and card-action queue refetch). The PostgreSQL, auth E2E,
  and desktop/Rust checks were not re-run because no schema or desktop contract changed.
  PostgreSQL remains gated by `TEST_POSTGRES_URL`.
- **Status:** complete (Slice 13).

### Slice 15 — Sets and reconciled sessions (renumbered from 14 on 2026-11-03)

- **Objective:** a bounded block has a beginning and an end, can be paused and resumed
  without losing its progress, and survives reviews performed outside it.
- **Requirement IDs / ADRs:** `REQ-SESS-012`, `REQ-SESS-013`, `REQ-SESS-014`; ADR 0045
  (amends ADR 0015; supersedes ADR 0016's filtered-abandons rule).
- **Dependencies:** Slice 13 (the stream must exist before sessions stop being the default).
- **Affected modules/interfaces:** `modules/sessions/{models,service,api,schemas,weighted}`,
  `infrastructure/sessions`, `modules/reviews/service.py`, `panels/review`,
  `panels/browser` (save-filter-as-set entry point).
- **In scope:** composable set configuration (scope × weights × ahead × target) replacing
  the `mode` enum; filtered + weighted combination resolved over the filtered universe's
  first-level deck branches; pause instead of abandon when another session starts; several
  paused sessions with one running; reconciliation on open/resume (deleted/suspended/buried,
  `ahead` by `last_review > queue_as_of`, others by current due state); completion when no
  unresolved item remains; progress shown as remaining.
- **Out of scope:** a dedicated named-set table (deferred), plan-day sessions, set history
  UI, and rebalancing a weighted set after outside reviews.
- **Acceptance criteria:** a paused set's member reviewed in the stream is dropped when the
  set is resumed, without a second review; a member that is due again (for example a
  same-day learning repetition) stays pending; an ahead member is resolved by `last_review`;
  starting a second session leaves the first paused rather than abandoned; a filtered +
  weighted set allocates across the filtered universe's deck branches and reports
  shortfalls; a session with no pending items completes and never shows a stale "in-session
  reviewed" count as completion.
- **Tests:** unit — composition of scope × weights × ahead, weight inheritance inside a
  filtered universe, reconciliation rules and their boundaries; integration — multiple
  paused sessions with one running, pause on start, resume reconciliation, completion,
  daily-allowance exclusion for ahead/filtered; Playwright — pause one set, review a member
  in the stream, resume and see it removed; compose a filtered + weighted set.
- **Verification commands:** the Slice 13 list plus `pnpm workbench:e2e:auth` if auth
  storage changes.
- **Documentation/migration updates:** `docs/architecture/scheduling.md`, `CLAUDE.md`,
  `docs/tasks/slice-roadmap.md`. Migration only if implementation chooses persisted named
  sets; the plan of record needs none.
- **Delivered:** `StartSessionCommand`/`StartSessionSchema` carry `filtered`, `target_count`,
  `weights`, and `weight_profile_id` instead of `mode`; scope `include_new` is the single
  new-card switch. `start_session` dispatches on the axes: a weighted set (deck-only for a
  due-driven set, any scope when filtered) requires a positive target; a filtered set
  selects every active matching card (learning/relearning, review, and new only when
  included) and tags items `filtered`; a target caps any set. Filtered + weighted resolves
  weights over the filtered universe's first-level branch (the selected decks when the
  scope is deck-only, else each card's top-level ancestor), allocates with each preset's
  allowance effectively unlimited, excludes NEW cards from the allocation, and reports the
  unallocated remainder. `review_session_items` are still the tag carrier, so filtered
  reviews keep bypassing daily claims. Starting a set pauses any running set; resuming
  pauses whichever set is running, so several sets can be paused. `SessionService._reconcile`
  runs whenever an active set's state is read and when a paused set is resumed: it drops
  planned items whose card is missing/soft-deleted/suspended/buried, resolves
  `ahead`/`filtered` items by `last_review > queue_as_of`, and resolves other items when the
  card is no longer due (`due > now`); a same-day learning repetition that is due again
  stays pending.
  Resolved items are stored as skipped (no item-status migration), a set with no pending
  item completes, and resuming such a set returns it completed. The Review panel reports
  `N remaining · M reviewed · K dropped`; the Start Session panel became the composable-set
  launcher with filtered, target, weight-profile/table, and ahead controls. Session settings
  JSON is schema 2. No database migration; schema remains 18.
- **Evidence (2026-11-03):** `pnpm ci:backend` passed 351 tests with 7 PostgreSQL skipped
  (ruff and strict mypy clean), including the new reconciliation unit tests and session-set
  integration tests; `pnpm client:typecheck` and 21 client tests; `pnpm workbench:typecheck`,
  174 Vitest tests, and the Vite build; the local Playwright suite ran 74 tests on an
  isolated temporary library (73 passed; one deck-drag spec failed once and passed on
  rerun — known drag flake, unrelated), including the new `session-sets.spec.ts` (a paused
  set drops a member reviewed in the stream; a filtered + weighted set is composed from the
  Start Session launcher). The PostgreSQL, auth E2E, and desktop/Rust checks were not re-run
  because no schema or desktop contract changed.
- **Status:** complete (Slice 15).

## Deck overview widgets (2026-11-02)

- **Status:** implemented in the working tree. Selecting the Decks activity opens the
  primary sidebar and the `overview` panel together; the sidebar's **Overview** link
  reopens the panel after it has been replaced. Deck names keep their single-click select
  and a deck click now scoping the Overview rather than opening Deck Summary.
- **Deck scope:** clicking any deck row emits `overview.deckRequested`; the shell
  focuses or opens the single Overview panel and sets the shared scope. The title becomes
  a ` > ` breadcrumb of the deck path, and every figure is limited to that deck and its
  descendants: summary counts, learned/unseen, done estimate, today's study cards/time,
  cards/minute, minutes remaining, total and past-week time, and the heatmap streaks. The
  scoped Study Now starts a normal session with `deck_ids: [deck]`; the All Decks Study Now
  keeps `deck_ids: []`. **← All Decks** (or reselecting the Decks activity) clears the
  scope. `GET /v1/stats/overview` accepts an optional `deck_id` and returns `deck_id` plus
  a `title`; an unknown deck is a 404.
- **Multi-selection and block drag:** inside organize mode, Shift+click extends the
  selection across the visible deck rows and Ctrl/Cmd+click toggles one row; outside it,
  clicks only scope the Overview. While organizing, the main window keeps the deck or All
  Decks summary that was active before the mode was entered. Dragging any selected row
  moves the whole block (topmost
  selected decks, in visible order) onto another deck, onto an insertion line between
  siblings, or onto Top level. Organize mode is entered from the ⋯ → Organize deck menu,
  which clears the previous highlight(s) without changing the Overview; an Undo icon beside
  Top level reverses the last move while organize mode is active. Self/descendant moves remain rejected, and the block keeps its relative order.
- **Full summary:** the top of the panel mirrors Deck Summary at collection scope
  (`All Decks`). The summary card's border spans the same centered column as the two
  widgets, while its content keeps the Deck Summary's 420px layout: New/Learning/Review,
  Mature/Young, Learned/Unseen, Total and percentages, Done in/on, and Study Now, which
  starts a normal session over every deck. The header row (OVERVIEW left, Study Now right)
  shares the cards' centered column, so both edges align with the summary border. The
  widget column is sized just past the review calendar's natural width rather than filling
  the pane. The done estimate sums the daily limits of
  the presets in use (each preset counted once) and combines the new and review completion
  days. Counts exclude suspended and buried cards; only review cards whose due instant has
  passed count as Review.
- **Widget 1 (study stats):** adapted from the Progress Bar / More Overview Stats add-ons.
  It shows today's studied cards and time with seconds per card, cards per minute, the
  estimated minutes left (`ceil(total / max(1, cards-per-minute))`), the
  New/Learn/Reviews/Due/Total counters (`Due = Learn + Reviews`, `Total = New + Due`), and
  total and past-week study time.
- **Widget 2 (review heatmap):** adapted from Glutanimate's Review Heatmap. A Sunday-first
  53-week grid covers the last 365 study days at five levels scaled by the year's maximum
  count. Daily average is reviews over active days; Days learned is active days / 365;
  longest and current streaks follow consecutive review days, and a current streak
  survives through a day without activity only until the next day begins.
- **API:** `GET /v1/stats/overview` is read-only and user-scoped. It returns the counts
  (including mature, young, and total cards), the done-in/on estimate, today's and lifetime
  study durations, and the heatmap day list plus computed summaries. The OpenAPI snapshot
  and generated client include `OverviewStatsOut`.
- **Verification:** backend overview tests (populated and empty libraries), workbench
  heatmap unit tests, client/workbench typechecks, the Vite build, and
  `e2e/overview.spec.ts` on an isolated temporary library. The layout was measured in the
  browser: all three cards use the same calendar-width column, the header edges align with
  the summary border, and the summary content stays 420px.

## Graphics statistics window

- **Status:** implemented in the working tree. New read-only module `statistics` with
  `GET /v1/stats/graphics`; no database schema or migration change. The OpenAPI snapshot
  and generated client were regenerated.
- **Delivered:** a **Graphics statistics** icon in the fixed activity bar opens a
  `graphics-statistics` panel titled **Statistics**. The toolbar sets deck scope
  (collection or one deck subtree), the browser search grammar, and last-12-months/all-
  history; the ⋯ menu offers Refresh, Reset graph options, and Reset graph order. The
  graphs are split into six tabs: **Calendar**; **Workload** (Today, Added, Future Due);
  **Collection** (Card Counts, Reviews); **Retention** (Retention, Review Intervals);
  **Card Memory** (Card Stability, Card Difficulty, Card Retrievability); and **Review
  Habits** (Hourly Breakdown, Answer Buttons). Every graph keeps its own controls
  (backlog/cumulative line, year arrows, Time, suspended/buried, 1m/3m/1y/all,
  1 month/50%/95%/all, Young/Mature/All, answer-range and added-range) and its NO DATA
  message. Each graph has a **⠿** drag grip and Alt+Left/Right keyboard movement, movable
  only within its tab; the active tab and each tab's order persist under
  `fsrs-cards.statistics.active-tab.v1` and `fsrs-cards.statistics.graph-order.v1`. A tab
  whose graphs are all hidden shows an instruction. Settings gained a **Statistics**
  checkbox list grouped under the same tab titles, with **Show all graphs**; the selection
  lives in this browser profile under `fsrs-cards.statistics.visible-graphs.v1` and updates
  an open window via the `statistics.visibilityChanged` event. Backend scoping reuses the browser search
  grammar and a deck's descendants; the report includes suspended/buried counts, current
  intervals, card stability/difficulty, preset-based retrievability, retention by
  Young/Mature and period, local-hour success, answer-button mixes, and card additions.
- **Traceability:** `apps/api/src/fsrs_cards_api/modules/statistics/`,
  `infrastructure/statistics/repository.py`, `ContentService.statistics_cards` →
  `apps/workbench/src/panels/graphicsStatistics/`,
  `src/shell/statisticsPreferences.ts` (graph ids, tabs, visibility, active tab, order),
  `src/shell/{activities,ActivityBar,panelRegistry,types}.ts`,
  `src/shell/layout/schema.ts`, Settings panel → `tests/statisticsPreferences.test.ts`,
  `e2e/graphics-statistics.spec.ts`, and `apps/api/tests/integration/statistics/`; docs
  `docs/help/graphics-statistics.md`, `docs/architecture/{workbench,overview,scheduling}.md`,
  and `CLAUDE.md`.
- **Evidence (2026-11-02):** backend `ruff`/strict `mypy` clean and 287 passed / 7
  PostgreSQL skipped, including the three new graphics API tests; client typecheck;
  workbench typecheck and 145 Vitest tests; Vite build; the new Playwright spec passes 2/2
  on an isolated temporary library, covering the six tabs and their counts, every graph in
  its tab, a range change, Alt+Left/Right reordering, drag-and-drop reordering, active-tab
  and per-tab order persistence after reload, the Settings checkbox and empty-tab state,
  search scoping, and Clear. The full local Playwright suite passes 59/59 on an isolated
  temporary library. Visual passes at 1280px were inspected for all six tabs. The auth
  suite, PostgreSQL suite, and desktop/Rust checks were not re-run.
- **Following task:** decide whether the top history toggle should also cap every
  time-series graph, and whether the graphics report needs its own saved search.

## Card types window redesign

- **Status:** implemented in the working tree. ADR 0040 adds an optional per-template
  `css` value stored in the template's `render` JSON, so the API contract and generated
  client change; there is no database-schema or migration change.
- **Delivered:** the Notes editor's Cards window is now a floating window portaled above
  the sidebars that moves when its title bar is dragged and resizes from its bottom-right
  corner (CSS `resize: both`, 960×640 default), split into **Template** and **Preview**
  halves with equal padding. The
  Template half's top strip has the three-line options menu (Restore to Default, Add /
  Rename / Remove / Reposition Card Type…, the disabled Deck Override…(off), Copy Info to
  Clipboard, and the disabled Browser Appearance…), the preview swap, Front / Back /
  Styling tabs, and a field box with a small insert (+) button at its right; the Preview
  half has Front / Back tabs and a ⋯ menu (Fill Empty Fields, Night Mode, Add Mobile
  Class). The Styling tab edits the selected card type's own CSS, applied to the preview
  with every selector scoped under the preview card. The bottom row holds the Card type
  selector, Generate box, and Yes/No Type-the-answer toggle on the left, with Save
  and Cancel on the right. The split is draggable; the swap icon cycles Both / Preview
  only / Template only; and every window keeps the `?` help button at its top right. A
  detach button opens the same editor in its own browser window, and the Review card
  applies the card type's CSS (the session content carries it as `css`). The
  Notes editor's deck row also replaces its deck ⋯ with a narrow labelled **New** button.
- **Traceability:** `apps/workbench/src/noteTypes/{TemplatesEditor.tsx,editors.module.css,preview.ts}`,
  `apps/workbench/src/noteEditor/{NoteEditor.tsx,NoteEditor.module.css}`,
  `apps/workbench/src/styles/tokens.css`, backend template schemas and service,
  `docs/decisions/0040-per-template-css.md` → `e2e/{zz-note-fields,notes-editor,zz-note-types-panel,shell}.spec.ts`;
  docs `docs/architecture/workbench.md`, `docs/help/card-types.md`, and `CLAUDE.md`.
- **Evidence (2026-11-01):** `pnpm ci:backend` (281 passed, 7 PostgreSQL skipped),
  `pnpm client:typecheck` and 19 client tests, `pnpm workbench:typecheck`,
  `pnpm workbench:test` (104 tests), `pnpm workbench:build`, and the full local Playwright
  suite (50/50) pass; the OpenAPI snapshot and generated client were regenerated.
- **Following task:** Deck Override and Browser Appearance remain placeholders.

## Review empty-state start control

- **Status:** implemented in the working tree; no API, database, schema, or layout change.
- **Delivered:** with no active session, the Review pane now renders the same card shell as
  a repetition: the message is centered in the card body and **Start a session** sits in
  the card's bottom bar, centered where **Show answer** sits on the front of a card. The
  Review-ahead controls stay above the message when a paused session allows them.
- **Traceability:** `apps/workbench/src/panels/review/{ReviewPanel.tsx,ReviewPanel.module.css}`
  → `e2e/shell.spec.ts` (bottom-bar centering); docs `docs/architecture/workbench.md` and
  `CLAUDE.md`.
- **Evidence (2026-11-01):** `pnpm workbench:typecheck`, `pnpm workbench:test` (104 tests),
  and the full local Playwright suite (49/49) pass against an isolated temporary library.
- **Following task:** decide whether the empty state should offer the Start Session setup
  panel (scope, weights, filters) alongside the one-click start.

## Deck sidebar headings, activity-bar reset, and 350px primary sidebar (layout v8)

- **Status:** implemented in the working tree; layout schema 8, no API, database, or
  migration change.
- **Delivered:** the Decks sidebar drops its uppercase section title, and the table's
  first column header reads **Decks** (New / Learn / Due unchanged). **Reset layout** is
  now an icon pinned to the bottom of the fixed activity bar instead of a text button in
  the sidebar footer; the `Ctrl K` palette command is unchanged. The primary sidebar's
  default and minimum width is 350px so the deck table is never truncated; the secondary
  sidebar keeps its own 200px minimum and 280px default. Layout migration v7 → v8 raises a
  stored primary width to 350 without discarding panels or any other saved layout state.
- **Traceability:** `apps/workbench/src/shell/{ActivityBar,ContextualSidebar,DeckTree,Workbench}.tsx`
  and `shell/layout/{schema,migrate}.ts` → `tests/layout.test.ts` (v7 → v8 migration,
  per-sidebar minima), `e2e/shell.spec.ts` (icon reset, header label, deck menu close), and
  `e2e/notes-editor.spec.ts` (the notes action bar may wrap below the retention control at
  narrow editor widths); docs `docs/architecture/workbench.md` and `CLAUDE.md`.
- **Evidence (2026-11-01):** `pnpm workbench:typecheck`, `pnpm workbench:test` (104 tests,
  14 files), `pnpm workbench:build`, and `pnpm workbench:e2e` (48/48) pass on alternate
  ports against an isolated temporary library. No backend, API, or database change.
- **Following task:** none; decide separately whether the notes action bar should stay on
  one line by collapsing overflow into a menu at narrow widths.

## Assistant chat layout (ADR 0037)

- **Status:** complete; no backend, schema, API, migration, or layout-version change.
- **Delivered:** the secondary sidebar's assistant mirrors the ChatGPT phone layout: a
  circular **Chat history** button, centered **Chat | Skills** segments (Skills is a
  placeholder pane), and a **New chat** / **Conversation options** pill. The history
  drawer has search over titles and message text, Pinned / Recents / Archived sections,
  **See all…**, a blue **New chat** footer pill, and an avatar button that opens Assistant
  settings. Every history row has a `⋯` menu for Pin/Unpin, inline Rename (Enter or blur
  saves, Escape cancels, empty keeps the old title), and two-step Delete; archived rows
  omit Pin, and deleting the active conversation selects the next most recent unarchived
  chat or starts a new one. Assistant settings also steps the panel's own text size
  between 80% and 140% in 10% increments (with a live preview), stored under
  `fsrs-cards.assistant.font-size.v1`; it scales only the assistant panel, and the app's
  own zoom still affects everything. User turns are right-aligned accent bubbles; assistant replies are unbubbled
  Markdown with a working Copy action and disabled thumbs-down/read-aloud/share
  placeholders. The pill composer has a `+` menu (Files reads text files into the prompt;
  Camera, Photos, and Plugins are placeholders) and disabled mic/voice buttons. The
  conversation menu offers Share, Pin, Add to project, Lock chat, Uploaded files, Find in
  chat, Archive, and two-step Delete; Pin, Uploaded files, Archive, and Delete work, the
  rest are placeholders. Conversations persist in this browser profile (at most 60,
  titles from the first user message) under `fsrs-cards.assistant.conversations.v1`, with
  `fsrs-cards.assistant.active.v1` and `fsrs-cards.assistant.mode.v1`; API keys remain per
  provider under `fsrs-cards.assistant.api-key.<provider>.v1`, and neither keys nor chat
  content reach the backend.
- **Traceability:** ADR 0037 →
  `apps/workbench/src/shell/{AssistantChat.tsx,AssistantChat.module.css,AssistantIcons.tsx,assistant.ts}`
  → `apps/workbench/tests/assistant.test.ts` and `apps/workbench/e2e/shell.spec.ts`; docs
  `docs/architecture/workbench.md` and `CLAUDE.md`.
- **Evidence (2026-11-01):** `pnpm workbench:test` (103 tests, 14 files) and the Vite
  build pass. Four assistant Playwright specs pass on alternate ports against an isolated
  temporary library, covering drawer listing, key persistence per provider after reload,
  conversation restore after reload, drawer-row Pin, Rename, and two-step Delete, and the
  panel-only text size scaling and its persistence after reload (the app root's font size
  stays 16px). `pnpm workbench:typecheck` passes. The full Playwright, api-client, backend,
  PostgreSQL, and desktop suites were not re-run because no backend or API contract
  changed.
- **Following task:** decide whether Skills, share, project assignment, chat locking,
  in-chat find, read-aloud, and voice become real features, and whether local
  conversations need export or backup.

## Assistant library read tools (ADR 0042)

- **Status:** complete (2026-11-02). Brief revision 2026-11-02 admits consented,
  read-only library access; no backend, schema, API, migration, or contract change.
- **Delivered:** a bounded webview tool loop (8 provider round trips) with five read-only
  tools — `search_cards` (1–50 results, 20 default), `get_note`, `list_decks`,
  `list_note_types`, `list_tags` — executed through the shared API client under the
  user's own token. A per-provider **Library access** consent in Assistant settings
  (`fsrs-cards.assistant.library-read.<provider>.v1`, default off, revoke applies
  immediately) gates advertising the tools; enabling shows an explicit consent box naming
  the provider. Results are capped at 16 KB (4,000 characters per note field); card rows
  and a note's cards are reduced to content and identity, with scheduling state, priority,
  flags, and suspension withheld. Results are treated as untrusted, and tool failures
  return to the model instead of aborting the turn. The reply
  shows a collapsible **Library lookups** receipt, persisted with the conversation. No
  review, statistics, plan, settings, preset, or write endpoint is exposed.
- **Decided scope:** reads are limited to notes and cards (plus the decks, note types,
  and tags needed to interpret them). Writes are explicitly deferred; when built they
  cover creating and editing notes, including creating a set of notes in one action, and
  must use proposal-then-approve. Assistant code edits, filesystem access, settings
  changes, and scheduling changes remain out of scope.
- **Traceability:** ADR 0042 → `apps/workbench/src/shell/assistant.ts` (permission
  storage, tool schemas per provider, argument bounds, the three provider loops, receipt
  types) and `AssistantChat.tsx`/`AssistantChat.module.css` (Model picker, consent box,
  receipts, reader wiring through `useServices`) → `apps/workbench/tests/assistant.test.ts`
  (schema builders, argument validation, truncation, tool errors, per-provider consent,
  OpenAI and DeepSeek tool loops with mocked transports, receipt normalization); docs
  `docs/architecture/workbench.md`, `CLAUDE.md`, and
  `docs/product/PROJECT_BRIEF.md` (REQ-ASSIST-001/002).
- **Evidence (2026-11-02):** `pnpm workbench:typecheck` clean, `pnpm workbench:test`
  passes 124/124, and `pnpm workbench:build` succeeds. `e2e/shell.spec.ts` passes 34/34 on
  alternate ports against an isolated temporary library, including the per-provider
  library-access consent test and an end-to-end tool call (mocked Anthropic tool_use →
  real `/v1/browser/cards` lookup → lookup receipt → final answer). The rest of the Playwright suite, backend, client,
  PostgreSQL, and desktop suites were not re-run because no backend, API, schema, or
  contract changed. The Anthropic loop is type-checked but, like the other two loops, not
  exercised against a live provider (that needs a user key).
- **Acceptance:** with the scope off, requests are unchanged and no library data is sent;
  with it on, the assistant answers from the learner's notes/cards, the chat shows which
  lookup produced each answer, and no write endpoint is called; turning the scope off
  takes effect on the next message.
- **Following task:** decide the write slice (create/edit notes and note sets,
  proposal-then-approve) in a separate ADR.

## Assistant web search across providers (ADR 0044)

- **Status:** complete (2026-11-02). No backend, schema, API, migration, CSP, or layout
  change.
- **Delivered:** web search is available from every provider. Anthropic requests declare
  the server-side `web_search_20250305` tool (`max_uses` 5) on every message, alongside
  the read-only library functions while consented; the Anthropic client pins its base URL
  so an ambient `ANTHROPIC_BASE_URL` cannot redirect the key. OpenAI moves from chat
  completions to the Responses API (`/v1/responses`) and declares
  `{"type":"web_search"}`. DeepSeek keeps its Responses API and now defaults to
  `deepseek-v4-pro`, the model that honours the tool; `deepseek-flash` remains selectable,
  is labelled “V4.1 Flash (no search)”, and shows an in-chat hint while selected. OpenAI
  and DeepSeek share one Responses transport; only `message`/`output_text` items are
  rendered and a provider-side search adds no library receipt.
- **Traceability:** ADR 0044 → `apps/workbench/src/shell/assistant.ts` (provider model
  lists, Anthropic and Responses tool builders, shared Responses transport, Anthropic base
  URL) and `AssistantChat.tsx`/`AssistantChat.module.css` (no-search hint) →
  `apps/workbench/tests/assistant.test.ts` (tool schemas, Anthropic search tool, OpenAI
  Responses loop, default model) and `apps/workbench/e2e/shell.spec.ts` (DeepSeek search
  request and Flash hint); docs `docs/architecture/workbench.md`, `CLAUDE.md`, and
  `docs/product/PROJECT_BRIEF.md`.
- **Evidence (2026-11-02):** `pnpm workbench:typecheck` passes, `pnpm workbench:test`
  passes 130/130, and the Vite build succeeds. The seven assistant Playwright specs pass
  on alternate ports against an isolated temporary library, including a mocked DeepSeek
  Responses request that asserts model `deepseek-v4-pro` and the `web_search` tool, and
  the Flash no-search hint. No live provider call was made (that needs a user key). The
  rest of the Playwright, backend, client, PostgreSQL, and desktop suites were not re-run
  because no backend or API contract changed.
- **Following task:** optionally expose a per-message “search first” control that sets the
  provider's tool choice, and decide whether provider search citations should be rendered
  as a separate source list.

## Deferred: assistant note writes (design notes, no work scheduled)

- **Status:** recorded for further development (2026-11-02). Not in scope; no ADR, code,
  or schedule yet. The read slice above is complete.
- **Decided scope when built:** creating and editing notes, including creating a set of
  notes in one action. Cards follow from notes. No settings, scheduling, code, or
  filesystem writes.
- **Blocking design issue — field-name homogenization.** Note types are user-editable
  (ADR 0032): field names and order are arbitrary per type, and renames migrate note
  values. The model has no default knowledge of a type's fields, so a write tool cannot
  hardcode `front`/`back`. ADR 0043 must choose the contract: real-field schema discovery
  (authoritative, schema passed every turn), role homogenization (front/back/cloze/
  prompt/options mapped to real fields by template `render.kind`), or normalizing writes
  onto canonical note types (constrains the learner's schema). A hybrid is likely:
  schema discovery as the contract, a role map as a convenience for built-in types, and a
  fallback to raw field names.
- **Other open questions for the same ADR:** required-field and cloze/option validation;
  explicit deck and note-type selection (never inferred); whether the proposal opens the
  Notes editor prefilled or writes through a new approval sheet; batch size cap and
  per-note atomicity for a set of notes; duplicate detection; audit record; undo.
- **Rejected up front:** a single "allow writes" switch, direct model-initiated writes,
  and destructive operations (delete, bulk field/template rewrites) as tools.

## Single-pane workspace and browser card editor (ADRs 0038 and 0039)

- **Status:** complete; layout schema 8, no database change.
- **Delivered:** the central workspace no longer shows Dockview tabs. Each group holds one
  panel, opening any panel replaces the active one (same-type panels are focused), and
  clicking an activity whose pane was replaced brings that pane back (superseded by
  ADR 0071: icons no longer re-open panes). A workspace bar at
  the top right splits the active pane vertically or horizontally, detaches the active
  group into its own same-origin popout window (`apps/workbench/public/popout.html`), or
  closes it. Layout migration v6 → v7 keeps only the active panel and rebuilds the tree
  without tabs; splits made from then on persist through Dockview JSON. Starting a session
  focuses Review. The Review presentation request is now StrictMode-safe and cannot
  overwrite an answered presentation, so a freshly mounted Review pane serves
  multiple-choice options reliably.
- **Browser editor:** the Notes editor moved to `src/noteEditor/NoteEditor.tsx`;
  `NotesPanel` is a thin wrapper and `panels/browse/BrowserEditCard.tsx` embeds the same
  editor in the browser. It starts open at 60% of the workspace height, docked bottom and
  full table width, with a border-draggable height; **Dock right** moves it beside the
  table with a draggable width and stacks the fields above the Front/Back preview with a
  horizontal draggable divider; **Hide** collapses it and **Show editor** / **Edit** /
  double-click reopen it. Selecting a row loads its note, **New note** starts one, and
  **Detach** opens the note in its own Notes split pane (`editor.detachRequested`). The
  pane's open/dock/size state persists in this browser profile.
- **Traceability:** ADRs 0038 and 0039 → `shell/{Workbench,events,layout/schema,layout/migrate}.tsx?`,
  `styles/dockview-theme.css`, `public/popout.html`, `noteEditor/*`,
  `panels/notes/NotesPanel.tsx`, `panels/browse/{BrowserEditCard,BrowsePanel,editorPane}.*`
  → tests `tests/{layout,browse}.test.ts`, `e2e/shell.spec.ts` (replace/split/close/
  detach), `e2e/browse.spec.ts` (editor load/collapse/dock/detach), and the Notes editor
  suite.
- **Following task:** moving panels between existing groups without replacing them, and
  an unsaved-changes guard for the browser editor when a selection changes.

## Optional live browse search (2026-11-02)

- **Status:** complete; no API, OpenAPI, schema, migration, CSP, or layout change.
- **Delivered:** a **Live** toggle on the Browse search form, off by default and persisted
  under `fsrs-cards.browse.live-search.v1`. When on, the draft query is committed 200 ms
  after typing stops through the same `applySearch` path as Enter, so pagination,
  selection, and message state reset identically. Enter/Search commit immediately; turning
  Live off cancels a pending commit and restores Enter-only behavior. Responses are
  generation-guarded so only the newest query may update the table or loading state.
- **Traceability:** `apps/workbench/src/panels/browse/{liveSearch.ts,BrowsePanel.tsx}` →
  `apps/workbench/tests/browse.test.ts` (preference helpers) and
  `apps/workbench/e2e/browse.spec.ts` (default-off, type-ahead, and toggle-off flows);
  docs `docs/help/browse.md`, `docs/architecture/workbench.md`, and `CLAUDE.md`.
- **Evidence (2026-11-02):** `pnpm workbench:typecheck`, `pnpm workbench:test` (133 tests,
  14 files), and the Vite build pass; `e2e/browse.spec.ts` passes 4/4 on alternate ports
  against an isolated temporary library. Backend, PostgreSQL, auth E2E, and desktop checks
  were not re-run because no API or schema changed.
- **Delivered (2026-11-05, ADRs 0076–0077):** `/v1/browser/cards` now reads the maintained
  `browser_cards` projection instead of loading every row per request; the grammar compiles
  to portable SQL with the Python evaluator as the oracle and fallback. Schema 27 holds the
  note search/sort projections and schema 28 the card projection. See the entry above for
  evidence.
- **Remaining escalation (documented, not scheduled):** only the full-text option remains
  relevant. SQLite FTS5 with the `trigram` tokenizer plus PostgreSQL `pg_trgm` GIN over the
  same folded/raw columns, always retaining the exact `LIKE` predicate. Trigger: collections
  above 250k cards, or Browse p95 above 250 ms at the observed size. It needs its own
  reversible, dialect-gated migration and the same equivalence corpus. The client-snapshot
  and server-row-cache options were not adopted: the former duplicates the grammar and the
  latter cannot help a new keystroke prefix.
- **Trigger for revisiting:** measure type-ahead latency at the real collection size
  (10k / 50k / 100k cards). If the post-debounce p95 stays under roughly 100–150 ms, keep
  the current scan. If it does not, take the full-text index first and write its ADR before
  any code or migration.
- **Following task:** none scheduled. The index is a documented proposal only; the UI,
  endpoint, schema, and ADR 0036 deferral remain as they are.

## Card browser (ADR 0036)

- **Status:** complete; no schema, migration, or layout-version change.
- **Delivered:** a **Browse** activity on the fixed primary bar (magnifier) opens the
  `browse` panel, an Anki-style card browser. `GET /v1/browser/cards` returns one row per
  card with content, deck path, template, tags, FSRS state/due/stability/difficulty,
  priority, flag, suspension, burial, marked state, and timestamps, plus `total` for
  paging. The service filters and sorts in Python over a single joined read so SQLite and
  PostgreSQL share one search language. The parser supports bare terms, `deck:`, `note:`,
  `tag:`, `field:`, `is:` (new/learn/review/due/suspended/buried/flagged/marked/young/
  mature), `flag:`, `added:`/`edited:`/`rated:`/`due:` study-day windows, `prop:`
  comparisons, `-` negation, `or`, parentheses, and `*`/`_` wildcards; malformed terms
  are 422s. The panel has search, a filter sidebar (Saved Searches, Today, Flags, Card
  State, Decks, Note Types, Tags; Ctrl appends AND, Shift appends OR, Alt negates, and a
  Filter box narrows the lists), sortable server-side columns with a chooser, 100-row
  paging, click/Ctrl/Shift selection, Anki-style flag/suspended/marked row accents, card
  actions (edit via the Notes panel, suspend,
  unsuspend, bury, flag, delete notes), and a note preview pane. Saved searches and
  visible columns persist in this browser profile. The old Browse & Start launcher is
  renamed **Start Session** (panel key `browser` unchanged).
- **Traceability:** ADR 0036 → `modules/content/{search,api,schemas,models,service}.py`,
  `infrastructure/content/{repositories,unit_of_work}.py`,
  `packages/api-client/src/client.ts` → `panels/browse/*`,
  `shell/{ActivityBar,activities,panelRegistry,types,layout/schema,help}.ts(x)` → tests
  `tests/unit/content/test_browser_search.py`,
  `tests/integration/content/test_browser_api.py`,
  `apps/workbench/tests/browse.test.ts`, `apps/workbench/e2e/browse.spec.ts`, and the
  client browser-search test. Help: `docs/help/browse.md`.
- **Following task:** the read-only detail pane was replaced by the embedded card editor
  (ADR 0039); remaining: Anki's Notes mode (aggregated one-row-per-note view); the remaining
  Notes/Cards menu commands (change deck, set due date, reset, reposition, create copy,
  add/remove tags, duplicates, find-and-replace) once their endpoints exist; and the
  FTS5-trigram/pg_trgm browser escalation when the ADR 0076/0077 trigger is reached.

## Editor toolbar and stacked preview (ADR 0035)

- **Status:** complete; no schema, API, or layout change.
- **Delivered:** a three-row editor toolbar above the fields (Fields…/Cards…/Type
  settings/Preview, style, paragraph, insert), larger icon targets, working plain-text
  insertions (lists, indent/outdent, rule, ™, Cloze), and a stacked preview with “Front of
  the Card” / “Back of the Card” blocks replacing the Front/Back toggle; the blocks split
  30/70 by default with a draggable, profile-persisted divider. The Preview button opens a
  window that reproduces the review card face (question, options, Show answer, answer)
  with card tabs and Close.
- **Traceability:** ADR 0035 → `panels/notes/NotesPanel.tsx`,
  `panels/notes/NotesPanel.module.css` → tests `apps/workbench/e2e/notes-editor.spec.ts`.
- **Following task:** completed by ADR 0058.

## Markdown and safe HTML card formatting (ADR 0058)

- **Status:** complete; no schema, API, or export change.
- **Delivered:** `CardMarkdown` renders GFM Markdown plus a sanitized `u`/`mark`/colour/
  alignment subset on every card face (preview, review, Preview window, template editor).
  `rehype-raw` + `rehype-sanitize` allow only the documented tags and semantic classes;
  links open through `src/platform`, images require an absolute `https:` URL. The editor
  toolbar now inserts bold, italic, strikethrough, underline, highlight, colour, alignment,
  Markdown bullets, links and images. Typed-answer comparison ignores formatting markers.
  Storage, CSV/Library JSON and the content hash still see raw text.
- **Traceability:** ADR 0058 → `src/noteTypes/{CardMarkdown.tsx,CardMarkdown.module.css,
  cardMarkdownPolicy.ts,TemplateSegments.tsx,cardSegments.ts}`,
  `src/noteEditor/NoteEditor.tsx`, `src/panels/review/{ReviewPanel.tsx,typedAnswer.ts}`,
  `src/platform` → tests `apps/workbench/tests/{cardMarkdown,cardMarkdownPolicy,
  templateSegments,cardSegments,typedAnswer}.test.ts` and
  `apps/workbench/e2e/notes-editor.spec.ts`; docs help and workbench/domain-model updated.
- **Known limits:** Markdown cannot span a `{{choices}}` or `{{correct_answers}}` marker;
  existing plain text containing `*`/`_`/`#`/list markers or indentation may render
  differently; media, math, abbreviation, WYSIWYG editing and a per-field plain-text switch
  remain follow-ups.

## Note-type conversion and the Note Types panel (ADR 0034)

- **Status:** complete; layout schema 6, no database change.
- **Delivered:** the Type and Deck controls stay available in both modes; changing the
  Type of a saved note converts the note (and warns first when the field counts differ,
  listing the values that will be lost) (fields map by name; old card bindings are soft-deleted; new cards come from
  the target templates; a target that generates no card is refused). A new activity-bar
  item **Note types** opens the `note-types` panel with a filterable list (New/Rename/
  Delete) and Fields/Templates/Options tabs, sharing the `src/noteTypes/` editors with
  the Notes panel dialogs (the duplicated inline editors were removed).
- **Traceability:** ADR 0034 → `modules/content/{service,api,schemas,models}` →
  `apps/workbench/src/noteTypes/*`, `panels/noteTypes/*`,
  `shell/{ActivityBar,activities,panelRegistry,layout/*}.ts(x)` → tests
  `tests/integration/content/test_note_type_api.py` and
  `apps/workbench/e2e/{zz-note-fields,zz-note-types-panel}.spec.ts`.
- **Following task:** the typed-answer input in the Review panel; a field-mapping dialog
  for conversions (name mapping is automatic today).

## Card template editing (ADR 0033)

- **Status:** complete; schema 16.
- **Delivered:** the Cards window is editable with Anki's behaviour — Options ▾ (Add Card
  Type… by copying, Rename Card Type…, Remove Card Type… with confirmation, Reposition
  Card Type…), Front/Back template textareas with Insert field, an informational Styling
  tab, a live preview, Generate-when (`requires_field`), and typed-answer
  (`answer_mode`). Tokens must name real fields; the front must not be empty; cloze note
  types keep one non-removable template. Adding a template creates its cards for every
  eligible existing note; removing soft-deletes that card type's cards and the template
  row; renaming/reordering move no cards. Built-ins materialize on first edit.
- **Schema:** `0016_template_editing` adds `card_templates.deleted_at`; round-trip
  verified.
- **Traceability:** ADR 0033 → `modules/content/{service,api,schemas,models}`,
  `infrastructure/content/{models,repositories,ports}`,
  `migrations/versions/0016_template_editing.py` →
  `apps/workbench/src/panels/notes/NotesPanel.tsx` → tests
  `tests/integration/content/test_note_type_api.py` and
  `apps/workbench/e2e/zz-note-fields.spec.ts`.
- **Following task:** the typed-answer input in the Review panel, then Review
  presentation for custom card types (the review UI still uses reveal-then-rate).

## Field customization (ADR 0032)

- **Status:** complete; schema 15.
- **Delivered:** the Fields window is editable — Add, Delete (two-step), Rename,
  Reposition (Move up/down), description, editing font/size, the browser sort field, RTL,
  HTML editor, collapse, and search exclusion — with `PUT /v1/note-types/{id}/fields`
  taking the complete list. Renames migrate note field keys and rewrite template tokens;
  deletions strip note values and template tokens; additions seed empty values in
  existing notes. Editing a shared built-in materializes a user-owned copy, moves the
  profile's notes and card bindings to it, and hides the built-in. Cloze templates name
  their rendered field (`render.field`), and deleting that field is rejected.
- **Schema:** `0015_field_customization` adds the field metadata columns and
  `note_types.sort_field_ordinal`; round-trip verified.
- **Traceability:** ADR 0032 → `modules/content/{service,api,schemas,models}`,
  `infrastructure/content/{models,repositories,mappers}`,
  `migrations/versions/0015_field_customization.py` →
  `apps/workbench/src/panels/notes/NotesPanel.tsx` → tests
  `tests/integration/content/test_note_type_api.py` and
  `apps/workbench/e2e/zz-note-fields.spec.ts` (runs last because it materializes Basic).
- **Following task:** template editing in the Cards window (card-type add/rename/delete,
  front/back template text, and styling), using the same materialize-on-first-edit rule.

## Terminology alignment (ADR 0031)

- **Status:** complete; documentation-only, no schema or behavior change.
- **Delivered:** the canonical glossary (note, note type, template, card type, card) in
  `docs/architecture/domain-model.md`; the same wording in the product brief, database and
  workbench architecture, help pages, and CLAUDE.md. Each template creates one card type;
  cards own their repetition data and render content from the note through the template.
- **Traceability:** ADR 0031, ADR 0030, ADR 0004 → `docs/architecture/domain-model.md`,
  `docs/product/PROJECT_BRIEF.md`, `docs/architecture/database.md`,
  `docs/architecture/workbench.md`, `docs/help/*.md`, `CLAUDE.md`.

## Note-type management (ADR 0030)

- **Status:** implemented in the working tree; schema 14. Supersedes the read-only note
  type stance of ADR 0004 for names, deletion, and options; field and template editing
  remain deferred.
- **Delivered:** six default note types (Basic, Basic and reversed card, Basic optional
  reversed card, Basic type in the answer, Cloze, Multiple Choice); floating, resizable
  Choose Note Type / Note Types / Options windows; Add by cloning, Rename, Delete (blocked
  while any note references the type; built-ins hide per profile), and per-type LaTeX
  options; template-driven card generation with `requires_field` and `answer_mode`; user
  and LaTeX options in `note_type_user_prefs`; `?` help icons replacing every Help button
  (status-bar hint on hover, online help on click); `status.hint` on the event bus.
- **Schema:** `0014_note_type_management` adds `note_types.user_id`,
  `note_types.latex_header/footer/svg`, `note_type_user_prefs`, and the two extra
  built-ins. Round-trip verified.
- **Traceability:** ADR 0030 → `apps/api/src/fsrs_cards_api/modules/content/{note_types,
  service,api,schemas}.py`, `infrastructure/content/{models,repositories,mappers}.py`,
  `migrations/versions/0014_note_type_management.py` →
  `apps/workbench/src/panels/notes/{NoteTypeDialogs,NotesPanel}.tsx`,
  `apps/workbench/src/shell/{HelpButton,StatusBar,events}.tsx` → tests
  `tests/integration/content/test_note_type_api.py`,
  `apps/workbench/e2e/notes-editor.spec.ts`.
- **Following task:** render the typed-answer box for Basic (type in the answer) in the
  Review panel (authoring and generation already ship `answer_mode: "typed"`), and make
  templates editable (see the field-customization section).

## Planning window sync (REQ-PLAN-001, REQ-PLAN-002)

- **Status:** implemented in the working tree after `aa154bc`; no migration or ADR.
- **Requirement:** the Planner keeps Start date and Days available in two-way sync
  through the read-only `POST /v1/plans/window` preview; blackout days are an integer
  strictly fewer than days available; the form shows the resolved exam study day.
- **Traceability:** `REQ-PLAN-001`/`REQ-PLAN-002` (`docs/product/PROJECT_BRIEF.md` §6) →
  `apps/workbench/src/panels/planner/PlannerPanel.tsx` and
  `apps/workbench/src/panels/planner/window.ts` →
  `apps/workbench/tests/plannerWindow.test.ts`,
  `apps/api/tests/integration/planning/`, and `apps/workbench/e2e/shell.spec.ts`.
- **Evidence (2026-11-01):** 215 backend tests passed and 7 PostgreSQL tests skipped
  (`222` collected); `ruff` and strict `mypy` pass. 13 api-client tests, 43 workbench
  tests, both typechecks, and the Vite build pass. 13 local Playwright tests pass on a
  fresh temporary library, including the new planner sync spec. The gated PostgreSQL
  suite, Rust/desktop checks, and a packaged desktop rebuild were not re-run.

## Activity bar sidebar toggle and resizable sidebar

- **Status:** implemented in the working tree; no API, schema, or database migration. The
  workbench layout schema moves to version 2 with a pure v1→v2 migration.
- **Behavior:** clicking an activity icon opens or switches the contextual sidebar to that
  area; clicking the already-active icon while the sidebar is open closes it. The active
  icon is highlighted only while the sidebar is open. Selecting an activity still focuses
  or opens its dockview panel. **Superseded by the 2026-11-05 sidebar-only refinement and
  ADR 0071:** icons now only toggle the sidebar, stay selected while collapsed, and open
  panels only through explicit sidebar actions. The sidebar is resizable by dragging its
  right edge or with
  Arrow/Home/End on the separator (200–600px, default 260px); the width is saved in the
  layout and restored on reload.
- **Traceability:** `REQ-SHELL-001`/`REQ-SHELL-002` (`docs/product/PROJECT_BRIEF.md` §8) →
  `apps/workbench/src/shell/activity.ts` → `apps/workbench/tests/activity.test.ts`;
  `apps/workbench/src/shell/layout/{schema,migrate}.ts` →
  `apps/workbench/tests/layout.test.ts`; the `ActivityBar`, `ContextualSidebar`, and
  `Workbench` shell components; Playwright cases in `apps/workbench/e2e/shell.spec.ts`.
- **Evidence (2026-11-01):** 50 workbench unit tests, typecheck, and Vite build pass. The
  activity-bar and sidebar-resize Playwright specs pass (also run alone); the layout and
  planner specs were re-run and pass. The full 15-test e2e suite was not re-run after the
  resize change. An earlier full run reused the running dev servers on ports 8000/5173 and
  had three pre-existing session failures because that dev library exhausted its
  20-new-cards/day preset limit (unrelated to these changes).

## Test-library cleanup, isolated E2E, CSV validation, and Decks tree

- **Status:** implemented in the working tree; no API, database-schema, or migration change.
  The disposable dev library was reset and its polluted snapshot archived outside the repo.
- **Cleanup:** the E2E runs had created 40 test decks, 65 notes in them, 5
  “Transfer import question” notes in Default, 27 sessions (one active), 34 review logs,
  10 plans, and 5 manual backups in `apps/api/data`. The library was archived to
  `%TEMP%\fsrs-cards-cleanup-20261101-020627` and recreated with `alembic upgrade head`;
  the fresh app has only the Default deck and settings. The installed desktop library is a
  separate file and was not touched.
- **E2E isolation:** `apps/workbench/playwright.config.ts` now creates a temporary library
  per run, sets `DATABASE_URL`/`LIBRARY_PATH`, and uses `reuseExistingServer: false` for the
  API. The suite refuses to run while a dev API owns port 8000, so tests cannot write to a
  real library.
- **CSV validation:** `import_csv` now reports rows whose parsed column count differs from
  the header instead of silently importing shifted data. The malformed row in the test file
  was repaired in a copy at `%USERPROFILE%\Downloads\temp1-fixed.csv`; the original was not
  modified. Duplicate detection remains deferred; import is still additive.
- **Decks activity/tree:** `REQ-SHELL-003` (`docs/product/PROJECT_BRIEF.md` §8) →
  `apps/workbench/src/shell/{DeckTree.tsx,deckTreeBuilder.ts,activities.ts,ContextualSidebar.tsx}`
  → `apps/workbench/tests/deckTree.test.ts` and the Playwright deck-tree spec. It adds a
  Decks activity icon and a nested, click-collapsible deck/subdeck tree in the primary
  sidebar; `buildDeckTree` is pure and unit-tested; the tree refreshes on
  `decks.changed`/`library.changed`.
- **Evidence (2026-11-01):** 215 backend tests passed and 7 PostgreSQL tests skipped (222
  collected); `ruff` and strict `mypy` pass; 53 workbench unit tests, typecheck, and Vite
  build pass; 16/16 local Playwright tests pass on the isolated temporary library. The
  auth Playwright suite and desktop/Rust checks were not re-run.

## Header controls and secondary sidebar

- **Status:** implemented in the working tree; the workbench layout schema moves to version
  3 with a pure v2→v3 migration (v1→v2→v3 chain).
- **Behavior:** Commands moved to the left of the header. The right-side icon group has two
  disabled placeholders (notifications/help), the primary-sidebar toggle, and the
  secondary-sidebar toggle. The secondary sidebar is a right-side auxiliary region, closed
  by default (default 280px, clamped 200–600px), resizable by dragging its left separator
  or Arrow/Home/End; its open state and width persist in the layout and restore on reload.
  The secondary region currently shows a placeholder; its content is future work. (Later
  filled by the assistant chat below.)
- **Traceability:** `REQ-SHELL-004` (`docs/product/PROJECT_BRIEF.md` §8) →
  `apps/workbench/src/shell/{Workbench.tsx,SecondarySidebar.tsx,layout/schema.ts,layout/migrate.ts}`
  → `apps/workbench/tests/layout.test.ts` and the Playwright header/secondary spec.
- **Evidence (2026-11-01):** 54 workbench unit tests, typecheck, and Vite build pass;
  17/17 local Playwright tests pass on the isolated temporary library. The auth Playwright
  suite and desktop/Rust checks were not re-run.

## Hierarchical deck paths and tag convention

- **Status:** implemented in the working tree; no API, database-schema, or migration change.
- **Behavior:** the new-deck input accepts `Parent::Child::Leaf`; missing ancestors are
  created through `parent_id`; the Notes deck selector shows full `::` paths and the Decks
  sidebar tree renders the hierarchy (deck labels 120%, top-level labels bold). The Decks
  section header's ⋯ menu has an “Organize deck” toggle (off by default); only then are
  rows draggable, insertion lines between rows and the “Top level” drop zone shown. Drop
  onto a deck to nest it, onto an insertion line to reorder it between siblings, or onto
  Top level to move it out; moving changes `parent_id`/sibling positions only,
  self/descendant moves are rejected, and the tree plus Notes paths refresh. Notes require
  a deck; the Top level is grouping only and a new note without a specific deck goes to the
  seeded Default deck. Tags use `::` for hierarchy; the full path is stored as one
  normalized (lowercased) tag; CSV tags split on `;` and preserve `::`; a tag tree is
  future work.
- **Traceability:** `REQ-CONTENT-001`/`REQ-CONTENT-002`/`REQ-CONTENT-003`
  (`docs/product/PROJECT_BRIEF.md` §3) → `apps/workbench/src/panels/notes/{NotesPanel.tsx,deckPath.ts}`
  and `apps/workbench/src/shell/{DeckTree.tsx,deckTreeBuilder.ts,ContextualSidebar.tsx}`;
  `apps/api/src/fsrs_cards_api/modules/content/{service,api,schemas}.py` and
  `packages/api-client/src/client.ts` for `move_deck` →
  `apps/workbench/tests/{deckPath.test.ts,deckTree.test.ts}`,
  `apps/api/tests/integration/content/test_content_service.py`, the transfer tag test, the
  client `moveDeck` test, and the Playwright deck-path/drag/reorder/Default specs.
- **Evidence (2026-11-01):** 217 backend tests passed and 7 PostgreSQL tests skipped (224
  collected); `ruff` and strict `mypy` pass. 14 api-client tests, 63 workbench unit tests,
  both typechecks, and the Vite build pass; 21/21 local Playwright tests pass on the
  isolated temporary library, including organize-gated nest/out, between-sibling reorder,
  and the Default-deck note fallback. The transfer test covers `Medicine::Cardiology`
  normalized to `medicine::cardiology`. The planner sync spec also passes after a
  stale-target race fix in the planner form. The auth Playwright suite and desktop/Rust
  checks were not re-run.

## Deck browser table, explicit note decks, and planner initial-preview race

- **Status:** implemented in the working tree; no database schema or migration change. The
  workbench layout schema moves to version 4 with a pure v3→v4 migration.
- **Deck table:** the primary sidebar's Decks activity is now an Anki-style table with
  Deck | New | Learn | Due columns. `GET /v1/decks/counts` returns each deck's own NEW,
  learning/relearning, due-review, total, and mature/young review counts (mature means
  review stability of at least 21 days); `rollUpDeckCounts` sums them into every
  ancestor. Counts are colored (New accent, Learn warning, Due success), all labels and
  counts use the 120% deck-label size, first-level decks are bold, and depth is indented.
- **Deck summary:** double-clicking a deck name opens or focuses a Deck Summary panel. It
  shows the deck path and subtree-rolled New, Learning, Review, Mature, Young, Learned,
  Unseen, and Total counts with percentages, plus an estimated “Done in N days / on date”
  from the deck preset's daily limits and a Study Now button that starts a normal,
  subdeck-inclusive session and focuses Review.
- **Navigation:** `+`/`−` only expands or collapses; clicking a deck name only highlights it
  (dark row highlight and first-level ancestor), remembers it for the Create Deck
  suggestion, and never opens a panel. Double-clicking opens the Deck Summary. The
  hover-revealed cog menu has Rename, Options, Export, Import, Delete, and Reset deck
  (reset remains a disabled placeholder because forgetting cards needs a scheduling
  contract and a new ADR); Options toggles the New/Learn/Due columns, persisted in the
  layout and restored on reload. A fixed Notes shortcut below the activity icons is the
  explicit way to focus or open the Notes pane.
- **Deck creation:** the section header's ⋯ menu lists New deck first, then the Organize
  deck toggle. New deck opens a small Create Deck dialog; if a deck is selected, the name
  input shows that deck's `Parent::Child::` path as a lighter placeholder suggestion, and
  Tab or ArrowLeft accepts it so the user can append the new segment. Typing replaces the
  suggestion. Missing ancestors are created through the shared `createDeckPath` helper
  (also used by the Notes panel).
- **Default and notes:** Default is an ordinary first-level deck and not a parent. New
  decks without a parent are siblings of Default. A note requires an explicit deck: the
  automatic Default selection is removed, the form shows “Choose a deck…”, Create note is
  disabled until a deck is chosen (including after the chosen deck disappears), and
  selecting a deck in the tree prefilters Notes and prefills the new-note deck.
- **Planner race:** a late settings load could re-issue the initial window preview and
  overwrite a start/days selector the user had already typed. The panel now skips that
  initial preview after any user edit, so the user's scheduled preview is not clobbered.
- **Traceability:** `REQ-CONTENT-001`/`REQ-CONTENT-002`/`REQ-SHELL-003`
  (`docs/product/PROJECT_BRIEF.md` §3 and §8) →
  `apps/api/src/fsrs_cards_api/modules/content/{api,schemas,service,models,ports}.py`,
  `apps/api/src/fsrs_cards_api/infrastructure/content/repositories.py`,
  `packages/api-client/src/client.ts` → `apps/workbench/src/shell/{DeckTree.tsx,
  deckTreeBuilder.ts,ContextualSidebar.tsx,Workbench.tsx,events.ts,deckPath.ts}`,
  `apps/workbench/src/panels/notes/NotesPanel.tsx`,
  `apps/workbench/src/panels/deckSummary/DeckSummaryPanel.tsx`,
  `apps/workbench/src/panels/planner/PlannerPanel.tsx`, and
  `apps/workbench/src/shell/layout/{schema,migrate}.ts` →
  `apps/api/tests/integration/content/test_content_service.py` (own per-deck counts),
  `apps/workbench/tests/{deckTree,deckPath,layout}.test.ts`, the api-client counts test,
  and the Playwright deck-table, explicit-deck, column-persistence, Create Deck suggestion,
  deck-summary/Study Now, and planner-sync specs.
- **Evidence (2026-11-01):** 224 backend tests collected, 217 passed and 7 PostgreSQL
  skipped; `ruff` and strict `mypy` pass. 15 api-client tests, 70 workbench tests, both
  typechecks, and the Vite build pass. 27/27 local Playwright tests pass on the isolated
  temporary library using alternate ports 8010/5180 while the developer servers stayed
  running. The auth Playwright suite, PostgreSQL suite, and desktop/Rust checks were not
  re-run.
- **Assumptions and limits:** “mature” is review stability ≥ 21 days (the app does not
  store an Anki-style interval); “Done in/on” is an estimate from the deck preset's daily
  new/review limits and is shown as “—” when a limit is zero; buried/suspended states do
  not exist in this app and are omitted from the summary; Reset deck remains disabled
  because forgetting cards needs a scheduling contract and a new ADR; a summary panel is
  per deck (several may be open at once).
- **Next task:** user review of the deck-table/summary visuals; decide whether Reset deck
  (forget cards) gets an ADR and a supported scheduling operation.

## Secondary-pane AI assistant (v1)

- **Status:** implemented in the working tree; no backend, API, schema, or migration change.
  It is a deliberately small v1.
- **Superseded by:** ADR 0037 and the “Assistant chat layout (ADR 0037)” section above. The
  minimal chat, its `⋯` menu, and its in-memory-only conversation were replaced by the
  ChatGPT-style layout with a history drawer and browser-local conversations. This section
  records the original v1 behavior and is not current.
- **Behavior:** the secondary sidebar now hosts a minimal, phone-style assistant chat
  (user bubbles right, assistant bubbles left, a one-line composer with a round send
  button, no other chrome) that fills the panel width with minimal margins. Assistant
  replies render GFM Markdown (headings, lists, tables, inline code and code blocks,
  links, blockquotes) through `AssistantMarkdown`/`react-markdown`; raw HTML is not
  injected, and links open in a new window. The `⋯` menu in its upper-right corner opens
  Assistant settings and Clear chat. Assistant settings has a provider dropdown
  (Anthropic, OpenAI, DeepSeek) and one API key per provider; keys are stored in this
  browser profile under `fsrs-cards.assistant.api-key.<provider>.v1`, the active provider
  under `fsrs-cards.assistant.provider.v1`. After saving, the UI shows only `****` plus
  the last four characters (`****1234`) in the menu and the dialog, and the key input is
  masked. The chat sends the whole in-memory conversation to the selected provider:
  Anthropic (`claude-opus-5-5`) through `@anthropic-ai/sdk` with
  `dangerouslyAllowBrowser` (the SDK sends
  `anthropic-dangerous-direct-browser-access: true`), and OpenAI (`gpt-4o-mini`) or
  DeepSeek (`deepseek-chat`) through their OpenAI-compatible chat-completions endpoints
  with a bearer key. All calls are non-streaming with `max_tokens` 4096. Keys never reach
  the FSRS backend. Without a key for the active provider the composer is disabled and the
  pane says which provider to configure. Errors are mapped to short messages (rejected key,
  rate limit, network, other provider errors).
- **Desktop:** the Tauri CSP now allows `https://api.anthropic.com`,
  `https://api.openai.com`, and `https://api.deepseek.com` in `connect-src`; dev mode
  already had no CSP.
- **Security note:** v1 keeps keys unencrypted in localStorage, one per provider, and has
  no conversation persistence or streaming. Users on shared machines should remove keys
  when done; the hosted build sends a key only to the selected provider from the viewer's
  browser. OpenAI/DeepSeek browser calls depend on those hosts' CORS policy; a network
  error is shown rather than proxied through the FSRS backend.
- **Traceability:** `apps/workbench/src/shell/{AssistantChat.tsx,AssistantChat.module.css,
  AssistantMarkdown.tsx,assistant.ts,SecondarySidebar.tsx,SecondarySidebar.module.css}`,
  `apps/workbench/package.json`, `apps/desktop/src-tauri/tauri.conf.json` →
  `apps/workbench/tests/{assistant.test.ts,assistantMarkdown.test.ts}` (key masking and
  safe Markdown-to-HTML) and the Playwright per-provider key and rendered-Markdown specs.
- **Evidence (2026-11-01):** 70 workbench tests and the Vite build pass; the assistant,
  deck single-click, and full local Playwright suite pass on the isolated temporary
  library, including a routed Anthropic reply that renders headings, bold, lists, and
  inline code. Desktop packaging/Rust checks were not re-run.

## Review layout and foldable statistics

- **Status:** implemented in the working tree; no API, schema, or migration change.
- **Behavior:** the Review panel now fills its dock area instead of reserving a permanent
  260px column. The card stretches to the remaining width and height, and Preview plus card
  history appear in a side pane to the right. A `Stats` toggle next to Skip
  (`aria-pressed`, active styling) opens and closes that pane, letting the card use the
  full width when closed. Below 800px the pane stacks under the card.
- **Traceability:** `apps/workbench/src/panels/review/{ReviewPanel.tsx,ReviewPanel.module.css}`
  → the Playwright scoped-session spec (toggle changes `aria-pressed` and hides/restores
  Preview).
- **Evidence (2026-11-01):** included in the current-verification line below; the full
  local Playwright suite and the scoped-session spec pass.

## Deck Options panel and FSRS optimization

- **Status:** first wave implemented in the working tree; migration `0009_preset_optimization`
  adds `preset_optimizations` and moves `library_meta.schema_version` to 9; later wave migrations `0010_preset_options_and_suspensions` and `0011_deck_priority_weight` move it to 11.
- **Panel:** the deck cog's Options action now emits `deck.optionsRequested`; the shell
  opens or focuses a `deck-options` Dockview panel scoped by `deckId`. The panel selects
  the deck's shared preset (with a used-by count), saves it, and offers Add/Clone/Rename/
  Remove preset plus Save to all subdecks. Rename uses an in-app dialog. The single plane
  edits daily limits (preset scope), learning/relearning steps, desired retention and the
  this-deck override, maximum interval, fuzzing, leech threshold/action, timers, auto
  advance, display-order defaults, and the deck's priority weight. Burying and audio stay
  inactive; Easy Days is deferred.
- **Wave 2 behavior:** migrations `0010_preset_options_and_suspensions` and
  `0011_deck_priority_weight`. `preset_options` stores leeches, timers, auto advance, and
  the five display-order values. `card_suspensions` excludes suspended cards from normal,
  weighted, and ahead queues. A lapse at the threshold triggers Tag Only (`leech` note tag)
  or Suspend, re-alerting every half-threshold. The Review panel sends `duration_ms`, shows
  the optional timer, and runs auto advance. Deck priority weights multiply card priority
  by the first-level subdeck branch for single-deck scopes; multi-deck/filtered scopes use
  explicit card priority only. The Review Stats pane defaults closed and remembers the
  choice per browser profile. Display-order values are persisted but the queue still uses
  ADR 0012/0017 ordering until its dedicated wave.
- **Optimization:** `POST /v1/presets/{id}/optimize` and `POST /v1/presets/optimize-all`
  fit FSRS-6 parameters from the preset's review logs through the Rust `fsrs-rs-python`
  optimizer in the fsrs adapter. `GET /v1/presets/optimization-status` reports review/card
  counts and whether optimization is due. At least 400 reviews are required; 1,000 is the
  recommended threshold. Due means no prior optimization, or the review count has doubled
  after at least 30 days. Optimization is explicit and never reschedules cards (future
  reviews only). Each result is appended to `preset_optimizations` with the old/new
  parameter vectors and preset versions.
- **Traceability:** `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/optimizer.py`,
  `modules/content/{api,schemas,service,models,ports}.py`, `infrastructure/content/{models,repositories}.py`,
  `migrations/versions/000{9,10,11}_*.py`, and
  `apps/workbench/src/panels/deckOptions/*` → optimizer, preset-options, and
  leech/suspension tests plus the Playwright deck-options spec. ADRs 0025–0027 record the
  priority weighting, display-order defaults, and leech/suspension/timer decisions.
- **Evidence (2026-11-01):** backend suite passes (224 passed, 7 skipped) including the
  optimizer, preset-options, and leech/suspension tests; workbench Vitest 70 passed;
  Playwright 28/28.

## Review card-actions menu, flags, burials, and note actions

- **Status:** implemented in the working tree. Migration `0012_card_actions` adds
  `card_flags` and `card_burials`; `0013_retention_options` adds the per-user retention
  choice list. The schema is 13; the workbench layout schema moves to version 5 with a
  pure v4→v5 migration. ADR 0028 records the decisions.
- **Menu:** the Review card has a three-dot button in its bottom bar, beside the answer
  controls, and the bar itself is pinned to the card's bottom edge (**Show answer** closes
  the front, is only as wide as its label, and is centered; the four rating buttons close
  the back). Space or Enter reveals the answer from the question side. The button opens a
  two-section popover — **Card** and **Note** — above the trigger without reflowing the
  card. Anki's `Options`
  entry is deliberately absent; audio actions, auto advance, and the card's separate
  keyboard shortcuts are not part of this menu. Unimplemented entries (Forget card,
  Change note type…) stay laid out but disabled with a `soon` hint.
- **Card actions:** seven flag colors plus Clear (app-owned `card_flags`, colored kicker
  dot), Bury until the next study day (`card_burials`), Reset to NEW through the FSRS card
  repository with the version compare-and-set guard (review logs untouched), Set due date
  by days or `YYYY-MM-DD` for non-new cards, Suspend/Unsuspend, Card info, and Previous
  card info. Card info is an in-panel dialog with scheduling state, retrievability, note
  fields, and recent reviews.
- **Card options:** below the action items and a divider, Priority lists the five priority
  labels highest first and highlights the current value (no check marks). Retention lists
  the configured choices as a single horizontal row (lowest to highest) plus an Inherit row
  separated by a gap and divider; exactly one option is highlighted. Settings edits one to
  five whole percentages in 80–97 (defaults 80, 85, 90, 95, 97); the card menu shows only
  those choices. A card override is stored on the FSRS card's `retention_override`; Inherit
  clears it.
- **Note actions:** Edit (opens the Notes panel in edit mode via `note.editRequested`),
  Mark/Unmark (`marked` tag), Bury note, Suspend/Unsuspend note (all active cards),
  Create copy (same type/deck/fields/options/tags/priority, then opens it for editing), and
  Delete note (two-click confirmation). **Delete card** (two-click confirmation, Card
  section) soft-deletes one card through `DELETE /v1/cards/{card_id}` — review history
  stays and the queue skips the removed card. The note survives while another card
  remains; deleting a note's last card deletes the note with it (the service checks the
  note's remaining active cards in the same transaction).
- **Queue coherence:** bury, suspend, reset, set due date, note-level bury/suspend, and
  delete skip affected planned session items; burying additionally hides cards from newly
  composed normal, weighted, and ahead queues until the next study day. No action writes a
  review log.
- **Traceability:** `apps/api/src/fsrs_cards_api/modules/content/{api,schemas,service,ports,errors}.py`,
  `infrastructure/content/{models,repositories,unit_of_work}.py`,
  `modules/sessions/service.py`, `migrations/versions/00{12,13}_*.py`,
  `apps/workbench/src/panels/{review,settings,welcome}/*`,
  `apps/workbench/src/shell/{events,types,Workbench,ContextualSidebar}.tsx`,
  `apps/workbench/src/shell/layout/*`, and `packages/api-client/src/client.ts` → content
  service/API action and retention-choice tests, the burial queue test, client
  flag/due-date/retention tests, layout v4→v5 tests, and the Playwright
  `card-actions` spec.
- **Evidence (2026-11-01):** backend suite passes (238 passed, 7 PostgreSQL skipped);
  `ruff` and strict `mypy` pass; 18 api-client and 72 workbench unit tests pass; both
  typechecks and the Vite build pass; all 31 local Playwright specs pass on the temporary
  library with one worker.

## Note editor redesign and note-level card options

- **Status:** implemented in the working tree. ADR 0029 records the decisions; no new
  migration (note retention uses each card's existing `retention_override`; the schema
  remains 13). Playwright now runs with one worker because the suite shares one local
  profile.
- **Layout:** the Notes panel is a create/edit window. The top bar has Type, Deck,
  Retention, and Priority; the left is a live preview of the selected generated card with
  tabs for templates or cloze ordinals; the right holds fields, multiple-choice options,
  tags, and actions. The old left note list and deck filter are gone. **Open note…** is a
  searchable picker. The editor form fills the available pane width.
- **Panes:** a draggable vertical separator resizes the preview (20–70%, persisted per
  browser profile; hidden when stacked below 860px). A pane-layout icon cycles split →
  preview only → editor only and remembers the mode.
- **Toolbar and dialogs:** Fields… opens an Anki-style Fields inspector (numbered field
  list, disabled Add/Delete/Rename/Reposition, read-only Description/Editing Font/options,
  Focus field); Cards… opens an Anki-style Card Types inspector (Card Type selector,
  Options, Front/Back/Styling tabs, read-only templates, Front/Back preview with card
  selector, saved-card delete actions). Cloze wraps the current selection in `{{cN::…}}`
  with a 1–9 ordinal; Clear field and a character count complete the toolbar. Later slices
  added Markdown/safe-HTML formatting (ADR 0058) and editable note types/templates.
- **Card options:** Retention and Priority chips open small popovers; the retention menu
  lists Inherit plus the user's configured choices (ADR 0028), the priority menu lists the
  labels highest first, and the chosen value is highlighted. Both apply to every card the
  note generates. `NoteCreateSchema`/`NoteUpdateSchema` carry `retention_override`;
  `NoteOut` exposes the common override and `retention_mixed`.
- **Traceability:** `apps/api/src/fsrs_cards_api/modules/content/{api,schemas,service,models}.py`,
  `apps/workbench/src/panels/notes/*`, `apps/workbench/playwright.config.ts`, and the
  `notes-editor` Playwright spec → note retention API round-trip tests, updated
  shell/import specs, preview/options/cloze/resize/pane-cycle E2E coverage.
- **Evidence (2026-11-01):** backend suite passes (238 passed, 7 PostgreSQL skipped);
  ruff and strict mypy pass; 18 api-client and 72 workbench unit tests pass; both
  typechecks and the Vite build pass; all 31 local Playwright specs pass with one worker.

## Due/overdue display consistency

- **Status:** implemented in the working tree. No new ADR: ADR 0079 already defines active
  study cards as excluding new, suspended, and buried, and ADR 0087 already says new cards
  are not counted as due. No schema, OpenAPI, or migration change.
- **Objective:** every due/overdue/all-due surface agrees: All due = Due today + Overdue
  over active cards, and a new card is never due or overdue.
- **Changes:** the Browse Due cell and Card Info show `New` for a NEW card; a
  learning/relearning step that crossed a study-day boundary shows its day and real
  offset instead of a hardcoded `(0 d)`. Review Card Info and the Note editor's Saved
  cards list stop showing a NEW card's creation instant as due. `deck_state_counts`
  excludes suspended and buried cards from all six counts (new, learn, due, total,
  mature, young) with correlated `NOT EXISTS` checks on
  `card_suspensions`/`card_burials`.
- **Out of scope:** Browse sidebar filter counts and raw `prop:due`/`due:N` searches still
  count query matches (including suspended/buried/new); Today semantics are unchanged.
- **Traceability:** `apps/workbench/src/panels/browse/{browseUtils.ts,BrowseCardInfoDialog.tsx}`,
  `apps/workbench/src/panels/review/ReviewPanel.tsx`,
  `apps/workbench/src/noteEditor/NoteEditor.tsx`,
  `apps/api/src/fsrs_cards_api/infrastructure/content/repositories.py`, and
  `modules/content/{service,ports}.py` → `browse.test.ts`, `test_content_service.py`, and
  `test_browser_api.py`.
- **Evidence (2026-11-06):** `pnpm ci:backend` passes (550 passed, 7 PostgreSQL skipped)
  and `pnpm ci:frontend` passes (428 Vitest tests, both typechecks, and the build); the
  documentation integrity test passes.

## How to resume a workstream

Read, in this order:

1. `CLAUDE.md` — identity, routing table, boundaries, commands.
2. `docs/SDLC-GOVERNANCE.md` — process authority and quality gates.
3. [Workstream ownership](ownership.md) — active workstreams, owned paths, the integrator,
   and the scoped verification matrix.
4. This file — the current work, then `delivered-log.md` for new delivery records.
5. `docs/README.md` — the documentation index; then only the routed architecture documents
   and ADRs that the owned paths touch.
6. `git log --oneline` — what was actually delivered.

Do not re-read the entire ADR set or run the whole baseline at session start. The
initialization report is point-in-time; read it only when auditing the baseline.

Run the scoped verification row for your owned paths from
[ownership.md §Scoped verification matrix](ownership.md#scoped-verification-matrix). For
documentation changes, also run `pnpm docs:check`. If the workstream is integrating, closing a
milestone, or preparing a release, run the full baseline below instead.

## Full baseline (CI, nightly, release)

The following sequence is the integration and release gate, not per-session work:

```powershell
cd apps/api
uv sync
uv run alembic upgrade head
# Use a temporary DATABASE_URL for the downgrade if the dev library matters.
uv run alembic downgrade base
uv run alembic upgrade head
uv run pytest
uv run ruff check .
uv run mypy src
cd ../..
pnpm install
pnpm docs:check
pnpm client:typecheck
pnpm client:test
pnpm workbench:typecheck
pnpm workbench:test
pnpm workbench:build
pnpm workbench:e2e
pnpm workbench:e2e:auth
cd apps/desktop/src-tauri; cargo test; cd ../../..
pnpm desktop:check
pnpm desktop:backend:build
pnpm desktop:smoke
```

Do not prompt only "build using PROJECT_BRIEF.md". The brief states requirements; it does
not describe what exists or which decisions are settled.

## Documentation maintenance (every slice)

- [ ] A new, moved, or deleted document under `docs/` has front matter and is picked up by
      `pnpm docs:generate`; `docs/README.md` must still link every document.
- [ ] A new or removed ADR has front matter; `pnpm docs:generate` updates
      `docs/decisions/README.md` and its count.
- [ ] A delivered slice adds a record under `docs/tasks/slices/YYYY-MM-DD-<slug>.md`; never
      edit a delivered record.
- [ ] A new or renamed Help topic updates `docs/help/<topic>.md` and the `HelpTopic` union
      in `apps/workbench/src/shell/help.ts` together.
- [ ] A contract or invariant change updates the owning `docs/architecture/*.md` and
      refreshes its `Status`/`Date` line.
- [ ] The active workstream record in [ownership.md](ownership.md) is updated or closed.
- [ ] `CLAUDE.md` stays at or below 200 lines; task detail goes to the owning document plus
      a routing-table row.
- [ ] `pnpm docs:check` passes, then
      `cd apps/api && uv run pytest tests/architecture/test_documentation.py`.

Generated files: `docs/decisions/README.md`, the region between the `docs-index` markers in
`docs/README.md`, and `docs/tasks/delivered-log.md`. Never hand-edit those regions; run
`pnpm docs:generate` instead.

CI is defined at `.github/workflows/ci.yml` (PR gate) and `.github/workflows/e2e.yml`
(nightly/manual Playwright). It requires the two GitHub repositories, the `FSRS_FULL_*`
repository variables, and `SIBLING_REPOS_TOKEN`; see
`docs/SDLC-GOVERNANCE.md` §9.2. Until the variables and secret are configured and the first
CI run is green, `pnpm ci:backend`, `pnpm ci:frontend`, and `pnpm ci:postgres` are the local
gate.

## What exists now (slice 12)

- **Backend:** migrations `0001`–`0013` (schema version 13); fsrs-core store; content and
  authoring; all session modes with daily accounting; reviews/statistics; multiple-choice
  presentation; Settings; exam planning/staleness; native JSON and CSV/TSV import/export;
  email/password identity; expiring bearer tokens; online SQLite backups and maintenance
  endpoints; PostgreSQL support.
- **Hosting:** `AUTH_MODE=local|bearer`, Argon2id accounts, open registration behind
  `REGISTRATION_ENABLED`, expiring hashed tokens, login/logout, in-process login/registration
  rate limiting, admin password reset, cross-user isolation, CORS configuration, optional
  JSON logging, PostgreSQL daily-slot row locks, and a gated PostgreSQL suite (store
  contract, concurrency, schema, bearer auth, identity).
- **Deployment:** prepared-context Docker image, compose with PostgreSQL, migration
  entrypoint, health check, `.env.example`, account/token runbook, and hosted identity
  configuration. Hosted static serving is deferred.
- **Contracts/UI:** the complete workbench covers authoring in an Anki-style Add/Edit
  window (live Front/Back preview, Type/Deck plus Retention/Priority card options,
  Fields…/Cards… menus, Cloze insertion, resizable and toggleable panes), review with a
  card-actions menu (flags, bury, reset, due date, suspend, card/note info, edit, mark,
  copy, delete), MC shuffling, weighted/ahead/filtered modes, statistics, plans, settings
  (including card retention choices), import/export, the browser login/register/sign-out
  gate, and a Settings "Data & backups" section. Import supports file
  inputs, a sample CSV, header-aware mapping, a post-import refresh, and a "Review these
  cards" action. Desktop local mode skips login.
- **Desktop:** thin Tauri 2 shell with a bundled PyInstaller one-dir backend, Rust-side
  process lifecycle and single-instance guard, dynamic loopback transport, a per-launch
  bearer token, migrate-on-start into the local app-data library, automatic pre-migration and
  daily snapshots, in-app restore with rollback, and an unsigned per-user NSIS installer.
  `pnpm desktop:smoke` gates the frozen backend, including the backup API.

### Earlier slices (summary)

Slice 0 scaffold; slice 1 SQLite fsrs-core store; slice 2 content/authoring; slice 3 normal
sessions/reviews; slice 4 multiple-choice presentation and Settings; slice 5 weighted review;
slice 6 ahead/filtered review; slice 7 exam planning; slice 8 import/export.

### Slice status

| # | Slice | Status |
|---|---|---|
| 0 | Scaffold: monorepo, health, SQLite, shell, contracts, docs | Complete |
| 1 | SQLite fsrs-core store + `run_store_contract` | Complete |
| 2 | Content model, note types, authoring, decks/presets, priorities, groups, weights | Complete |
| 3 | Normal session queue and review flow | Complete |
| 4 | Multiple-choice presentation and Settings | Complete |
| 5 | Weighted review | Complete |
| 6 | Ahead, filtered review, weighted ahead fill | Complete |
| 7 | Exam planning and staleness | Complete |
| 8 | CSV/TSV and native JSON import/export | Complete |
| 9 | PostgreSQL, bearer auth, deployment | Complete |
| 10 | Desktop sidecar and Windows installer | Complete |
| 11 | Hosted email/password identity and login UI | Complete |
| 12 | Import-to-review polish and desktop backups/restore | Complete |
| 13 | Review stream (sessionless ordinary review, ADR 0045) | Complete |
| 14 | Note-type integrity and field-based Multiple Choice | Complete |
| 15 | Sets and reconciled sessions (ADR 0045) | Complete |
| 16 | Anki-style importer: positional CSV, Notes JSON, Library JSON, note GUIDs (ADR 0052) | Complete |
| 17 | Note identity, revisions, and canonical content hashing (ADR 0053) | Complete |
| 18 | Library JSON v2 and positional CSV export (ADR 0054) | Complete |
| 19 | Scoped export levels and simple CSV (ADR 0055) | Complete |

### Slice 10 (summary)

ADR 0022 resolves ADR 0010's deferred packaging:

- **Backend:** `app_factory` separated from `main`; `fsrs_cards_api.desktop` migrates the
  library in-process, refuses a newer schema, binds an ephemeral loopback socket, announces
  readiness on stdout, exits on stdin EOF, and checkpoints WAL. A configured
  `FSRS_API_TOKEN` guards local-mode business endpoints.
- **Packaging:** a PyInstaller one-dir spec and `scripts/build_desktop_backend.py` produce
  the backend under `apps/desktop/src-tauri/backend-dist`; `scripts/smoke_desktop_backend.py`
  verifies readiness, auth, schema, and shutdown. The Tauri bundle ships the directory as a
  resource and builds an unsigned per-user NSIS installer.
- **Shell:** Rust launches and supervises the sidecar (stdout handshake, log draining,
  stdin EOF, kill on exit), registers single-instance, and exposes `backend_info` /
  `backend_restart`. The workbench resolves the dynamic base URL plus token asynchronously,
  shows a boot screen, and injects the bearer header through the API client.
- **Data:** `%LOCALAPPDATA%\app.fsrscards.workbench\library\library.sqlite`, logs under
  `logs/api.log`, migrated on first launch.

Verified at slice 10: frozen backend smoke (schema 7, `/health`, 401/200 token), 21.2 MiB
installer built, installed per-user, launched twice (migration then fast start),
single-instance focus, graceful and forced shutdown of the sidecar, WAL checkpoint on normal
exit, and uninstall. (Slice 11 re-verifies the rebuilt installer at schema 8.)

### Slice 11 (summary)

ADR 0023 adds hosted email/password identity:

- **Data:** migration `0008_identity` adds normalized unique `users.email`,
  `users.password_hash` (Argon2id), `users.is_active`, and `api_tokens.expires_at`; schema
  version 8.
- **Identity:** `/v1/auth/config`, `/register`, `/login`, `/me`, `/logout`; open
  registration behind `REGISTRATION_ENABLED`; 30-day opaque bearer tokens by default; logout
  revokes the current token; `reset_password.py` rotates the hash and revokes all tokens.
- **Security:** Argon2id password hashing, generic credential failures, active-user and
  expiry checks, in-process fixed-window login/registration limits with `Retry-After`,
  `HTTPBearer` documented on protected operations, and no local-mode login.
- **UI:** the workbench probes auth config/me, shows `LoginScreen` only for hosted login,
  stores only the token in localStorage, handles session 401s by returning to login, and
  offers sign-out in the header. The desktop keeps using its launch token and skips login.
- **Tests:** password/limiter/email units, identity HTTP integration, migration 0008,
  PostgreSQL parity, OpenAPI snapshot, client auth/401 tests, workbench session/auth tests,
  and the hosted auth Playwright suite.

Verified: 185 backend tests passed / 6 skipped, 6 PostgreSQL tests, 10 api-client tests,
26 workbench tests, 10 local Playwright tests + 1 hosted auth test, 3 Rust tests, schema 8
migration round-trip, frozen sidecar smoke at schema 8, and the rebuilt 21.8 MiB installer
launched to the workbench with no login screen. Hosted registration/login/logout were
exercised in the browser; the packaged desktop still opens directly into the library.

### Slice 12 (summary)

ADR 0024 adds desktop library safety and makes the import-to-review loop obvious:

- **Import:** TransferPanel file inputs (CSV/TSV and JSON), a tracked sample CSV, header-aware
  field/tag/priority pickers, a JSON schema-version contract fix (8), a post-import
  `library.changed` refresh for the Notes panel, and a "Review these cards" action that opens
  Review. The Welcome panel now has a three-step quick start. No new import semantics: CSV
  cards are still NEW, additive, and subject to the preset new-card limit.
- **Backups:** an online SQLite backup service writes integrity-checked snapshots under
  `<library_dir>/backups/` (daily/pre-migration/manual/pre-restore), retains the newest 10
  daily snapshots, and exposes list/create through `/v1/maintenance/backups`. The desktop
  sidecar snapshots before migrating an older library and once per launch day after
  migration.
- **Restore:** Rust validates the selected backup, stops the sidecar, keeps a transient
  rollback copy of the library + WAL/SHM, replaces it, relaunches, and rolls back on failure.
  The Settings "Data & backups" section lists snapshots, creates one, reveals the folder, and
  performs a two-step restore; hosted PostgreSQL reports `supported: false` and keeps
  `pg_dump` guidance.
- **Tests:** online WAL backup/integrity/retention units, maintenance API/auth, startup
  pre-migration/daily tests, an import→review backend test, OpenAPI/client backup tests,
  import-review and backup Playwright specs, and Rust name/path/rollback tests.

Verified: 201 backend tests passed / 7 skipped, 7 PostgreSQL tests, 11 api-client tests,
31 workbench tests, 12 local Playwright tests, 5 Rust tests, the frozen sidecar smoke with
backup API, and a packaged end-to-end drill: manual backup → restore (post-backup note
removed, pre-restore backup present) → corrupt-backup restore (rolled back, current library
preserved). Installer: 21.86 MiB. No schema migration in this slice.

## v1, desktop packaging, hosted identity, and library safety complete — verification and handoff

Final verification sequence (from a clean checkout with the sibling repositories present):

```powershell
cd apps/api
uv sync
uv sync --group build
uv run alembic upgrade head
# Use a temporary DATABASE_URL for the downgrade if the dev library matters.
uv run alembic downgrade base
uv run alembic upgrade head
uv run pytest
uv run ruff check .
uv run mypy src
cd ../..
pnpm install
pnpm client:typecheck
pnpm client:test
pnpm workbench:typecheck
pnpm workbench:test
pnpm workbench:build
pnpm desktop:check
pnpm desktop:backend:build
pnpm desktop:smoke
pnpm desktop:bundle
pnpm workbench:e2e
pnpm workbench:e2e:auth
cd apps/desktop/src-tauri; cargo test; cd ../../..
```

Optional PostgreSQL suite (dedicated database; it drops/recreates the schema):

```powershell
$env:TEST_POSTGRES_URL = "postgresql+psycopg://user:pass@127.0.0.1:5432/fsrs_cards_test"
cd apps/api
uv sync --extra postgres
uv run pytest tests/integration/postgres
```

Hosted deployment: stage the build context, configure `deploy/.env`, and run compose (see
`deploy/README.md`).

Known limits at handoff:

- The desktop installer is unsigned: SmartScreen and AV warnings are expected. Code signing,
  auto-update, macOS/Linux, MSI, and opening an arbitrary library file remain future work.
- Backups are unencrypted full-library SQLite files. Daily snapshots are capped at 10, but
  manual/pre-migration/pre-restore snapshots are not auto-pruned; daily snapshots are created
  only on launch. Restore is desktop-only and reloads the app. Hosted PostgreSQL backups
  remain operator-run `pg_dump`/`pg_restore`; no hosted backup automation is included.
- Import remains additive and non-idempotent (re-importing duplicates notes); malformed
  rows whose parsed column count differs from the header are reported and skipped;
  field-based Multiple Choice imports through choice/correct columns (legacy custom MC
  option columns remain HTTP-only); JSON import is content transfer, requires an empty
  library, and is not a full backup. Duplicate detection/import idempotency and
  import/export of planning history remain future.
- Visual/DevTools inspection inside WebView2 remains a manual check; Playwright cannot drive
  it, though the packaged restore drill used the WebView2 debugging protocol.
- Hosted identity has no email verification, email-based password reset, OAuth, or refresh
  tokens; recovery is an admin CLI. The browser token lives in localStorage, so hosted
  deployments require HTTPS and a strict CSP. The rate limiter is per process (one uvicorn
  worker). Hosted static serving, per-user layout scoping, account-deactivation UI, and
  token rotation remain future work.
- Commits: `6530202` (v1), `6af75f3` (desktop packaging), `ecb673c` (hosted identity), and
  `dcfff77` (slice 12: import-review flow and desktop backups). The tree is clean.

### Post-handoff verification (2026-10-31)

The previously blocked hosted checks were executed locally with Docker Desktop running:

- PostgreSQL 16: all 7 gated tests in `tests/integration/postgres` pass (store contract,
  concurrent daily-slot claims, schema version/tables, bearer auth, identity columns/index,
  register/login/logout/expiry, and backups reporting unsupported).
- Docker Compose (re-run for slice 11): `scripts/prepare_deploy_context.py` stages the
  context, the image builds with the identity dependencies, the entrypoint applies migrations
  `0001`–`0008`, `/health` returns 200, unauthenticated `/v1/decks` returns 401, registration
  returns 201, `/v1/auth/me` and `/v1/decks` return 200 with the token, login/logout work
  (revoked token 401), duplicate email is 409, a weak password is 422, and
  `reset_password.py` revokes the active token and enables the new password.
  `library_meta.schema_version` is 8 in PostgreSQL.
- Fixed while verifying: the staging script now excludes `.git` (it previously copied both
  sibling repositories' Git metadata into the Docker context) and removes read-only files
  on Windows; the Dockerfile installed `exam_revision` while the staged directory is
  `exam-revision`.

The desktop packaging verification (2026-10-31):

- `pnpm desktop:backend:build` produces the one-dir backend; `pnpm desktop:smoke` passes
  readiness, `/health`, 401 without the launch token, 200 with it, local auth config/me,
  schema 8, backup list/create, and clean stdin shutdown.
- `pnpm desktop:bundle` produces `FSRS Cards_0.1.0_x64-setup.exe` (21.86 MiB). Installing it
  per-user, launching it twice (migration then fast start), the single-instance guard, the
  graceful and forced sidecar shutdown, WAL checkpointing, and uninstall were verified. The
  slice 12 rebuild was launched directly into the workbench (no login screen) and exercised
  through WebView2 debugging: create a manual backup, restore it (post-backup note removed;
  pre-restore backup present), then restore a corrupted backup and confirm the rollback
  preserved the current library. Both restore attempts restarted the sidecar successfully.
- Test counts: 201 backend passed / 7 PostgreSQL skipped, 11 api-client, 31 workbench,
  12 local Playwright, 7 PostgreSQL, and 5 Rust unit tests.

### Slice 14 — Note-type integrity and field-based Multiple Choice (2026-11-03)

- **Delivered:** positional note-type conversion with per-type field/correct-mark drafts
  and Save-time application; directional MC conversion rules (new notes free; saved
  non-MC → MC allowed with a warning; MC → non-MC and multi- → single-answer MC refused);
  field-based Multiple Choice (`front`, `choice_1…choice_8`, `correct`, with choices 1 and 2
  required); the single/multi-answer flag with a per-user override and the Fields/Options
  control; the synchronized `note_options` mirror and slot-preserving option IDs; correct-
  first shuffle with positional `a.`/`b.` display letters; radio-only correct controls and
  the per-type mark buffer; multi-select exact-match review using
  `card_presentation_options.selected` and `selected_option_ids`; hidden session correctness
  and MC answer; the MC CSV convention (one column per choice, prefixed cells, `(c)`/
  `(b)(c)` correct column, prefixed export, help topic); typed-answer review with a tolerant
  comparison; and cloze `{{c1::text::hint}}` hints.
- **Docs:** ADRs 0046–0049; amendments to 0007, 0011, 0030, 0032, 0033, and 0034; brief,
  architecture, CLAUDE.md, and help updates. `source` was considered and explicitly
  withdrawn from scope (Anki's defaults do not include it).
- **Schema:** migration `0018_field_multiple_choice`; schema and `EXPECTED_SCHEMA_VERSION`
  are 18. The migration converts the built-in MC type and its notes, preserves option rows
  and IDs, enables the per-user multi-answer flag for existing multi-correct notes, and
  backfills the presentation `selected` flags. Legacy custom MC types stay on the old path.
- **Verified:** full backend suite with `ruff`/`mypy`; 21 api-client tests; 24 Vitest files
  with 173 workbench tests; 69 local Playwright tests (including the updated MC, note-type
  panel, and typed-answer flows); OpenAPI/client regenerated; migration round-trip and the
  legacy-conversion unit tests; `pnpm workbench:build`.
- **Known limits:** Cloze Back Extra is deferred; media, math, abbreviation and WYSIWYG
  editing remain out of scope (Markdown/safe HTML arrived in ADR 0058); legacy custom MC
  clones keep the old `prompt` + `note_options` editor;
  images in typed content are not preserved because media is still out of scope.
- **Sequencing:** this work takes the slice-14 number. The separate slice-14 plan in the
  other session should be renumbered to 15 (or the then-current free number) after this
  lands.

### Slice 16 — Anki-style importer (2026-11-03)

- **Delivered:** three import formats sharing one note engine — positional CSV/TSV/delimited
  text (0-based `field_columns`, header text as labels only, guessed/overridden separator,
  optional header row, RFC 4180 quoting, row/column errors), Notes JSON
  (`fsrs-cards-notes` v1, fields by name or position), and Library JSON (`fsrs-cards` v2,
  restore/merge); a read-only inspect/preview endpoint; stable `notes.guid` with unique
  `(user_id, guid)`; GUID-first matching with normalized first-field fallback; Existing notes
  Update/Ignore/Duplicate, Match scope, tag-all/tag-updated, default priority/retention.
  The Transfer panel gained Import/Export tabs, the Anki-style File / Import options / Field
  mapping cards, and a result report. Export is unchanged in this slice.
- **Schema:** migration `0020_note_guid` (backfill + unique index); schema and
  `EXPECTED_SCHEMA_VERSION` are 20.
- **Docs:** ADR 0052; amendments to ADR 0011 and 0048; database/workbench architecture, help,
  and this roadmap.
- **Verified:** backend suite, ruff, mypy, OpenAPI/client regeneration and client tests,
  workbench typecheck/tests/build, and the import-review and shell Playwright flows.
- **Known limits:** v1 JSON export is not importable until the export-alignment slice; CSV
  import commits per row; first-field matching cannot follow a changed first field in a
  GUID-less file; HTML/media/.apkg/per-row columns remain out of scope.

### Slice 17 — Note identity and content hashing (2026-11-03)

- **Delivered:** UUID v7 identifiers for new notes (legacy and user-supplied GUIDs preserved);
  `notes.content_hash` (versioned canonical SHA-256 over note type key, fields, and tags) and
  `notes.revision`; revision increments only when master content changes (not deck moves, priority,
  retention, or scheduling); import unchanged/updated decisions use the canonical hash; Notes JSON
  accepts a base `revision` and `content_hash` and reports `stale_revision`; CSV export includes
  `note_guid`, `revision`, and `content_hash`; Library JSON carries the version fields; the future
  master/student synchronization design is recorded in `docs/architecture/synchronization.md`.
- **Schema:** migration `0021_note_content_hash`; schema and `EXPECTED_SCHEMA_VERSION` are 21.
- **Docs:** ADR 0053; amendments to ADR 0052; database/domain-model architecture, help, CLAUDE.md,
  and this roadmap.
- **Verified:** UUID/hash unit tests, note revision integration tests, stale-edit importer test,
  migration round-trip, full backend/frontend gates.
- **Known limits:** no change log, sync checkpoints, master/student accounts, student-owned
  override tables, tombstone retention policy, or single-record export endpoint yet. Hashing is for
  integrity/idempotence; future sync must use the change log for transmission order.

### Slice 18 — Export layer (2026-11-03)

- **Delivered:** `GET /v1/export/json` writes Library JSON v2 (note types incl. hidden with
  prefs, decks by path, notes with GUID/revision/content_hash, nested cards and review logs,
  groups, weights, sessions, settings, presets) and restores with the v2 importer. CSV export is
  one row per note with `note_guid, revision, content_hash, note_type, deck_path, tags, priority,
  retention` and a selected note type's fields in ordinal order (union when omitted); an unknown
  note type is a 404. The Transfer panel Export tab gained a Note type selector and Download
  JSON/Download CSV actions. CSV keeps the ADR 0048 Multiple Choice prefixes.
- **Docs:** ADR 0054; amendments to ADRs 0011/0052; database/workbench/help updates; roadmap and
  CLAUDE.md.
- **Verified:** export→restore round-trip (notes, cards, review logs), exported CSV→import
  unchanged round-trip, note-per-row export of a two-card note, API export parameters, client
  export URL, workbench and Playwright import/export flows.
- **Known limits:** CSV carries content only (no scheduling state); the export is still
  library/deck scoped, not a single-record scoped export; the AI record workflow uses the
  exported GUID/revision/hash.

### Slice 19 — Scoped export levels and simple CSV (2026-11-04)

- **Delivered:** `POST /v1/export/json` and `POST /v1/export/csv` accept a collection, deck
  (exact or subtree), Browser search, or note GUID/ID scope; CSV is limited to search/note scopes
  and gains a `format` of `full` or `simple`. Scoped Library JSON filters the flat read to the
  selected active notes and their dependency closure (used note types/prefs, decks and ancestors,
  referenced presets/settings, cards, logs, options, priorities; groups/profiles/sessions only
  when fully in scope) and carries a `scope` object; whole-collection output is unchanged. The
  simple CSV writes only field columns with raw values. The Transfer panel has JSON scope and CSV
  source/format selectors (Browser selection, saved search, GUID list, deck/subtree); the Notes
  editor and Browser selection bar have JSON/full-CSV/simple-CSV export menus; the deck menu opens
  the panel on the deck JSON scope. Browser selection and saved searches are shared shell modules;
  export intent is transient and not persisted in the layout.
- **Docs:** ADR 0055; ADR 0054 amendment; database/workbench/help/synchronization, product brief,
  roadmap and CLAUDE.md.
- **Verified:** scoped JSON by note GUID, note IDs, search, exact deck, and subtree (including an
  empty subdeck) with closure and scope metadata; unknown/deleted GUIDs and empty scopes are 422;
  scoped JSON restore and merge; scoped full/simple CSV (single note, search, note type,
  delimiter, raw MC values); collection output unchanged; OpenAPI/client regeneration; workbench
  typecheck/tests/build; Playwright import/export plus search/simple and deck-scope flows.
- **Known limits:** scoped JSON is a filtered full-library read; scoped exports include active
  notes only; groups/sessions with out-of-scope cards are omitted; a simple CSV is content
  interchange, not a full record (raw MC values are not fsrs_cards MC import syntax). A
  record-scoped access token for external editors remains future work.
- **Combined verification (2026-11-04):** `pnpm ci:backend` passed 387 tests with 7
  PostgreSQL tests skipped (ruff and strict mypy clean), including the OpenAPI snapshot,
  migration `0022`, stream/session-set, importer, identity, and transfer suites; the
  migration round-trip (`upgrade → downgrade base → upgrade`) reached
  `0022_mc_explanation` on a temporary library; `pnpm client:typecheck` and 21 client tests
  passed; `pnpm workbench:typecheck`, 203 Vitest tests, and the Vite build passed; the local
  Playwright suite passed 83/83 on isolated ports (8010/5180), including `review-stream`,
  `session-sets`, `shell`, export/import, card-action, and note-type flows. The Review panel
  now ignores card-option reads started by an earlier card action, so a stale refresh cannot
  restore a flag that a newer action cleared. PostgreSQL (`TEST_POSTGRES_URL`), the hosted
  auth E2E, and the desktop/Rust/packaging checks were not re-run because no authentication,
  schema, or desktop contract changed.

## Planned slices 20–21 — Mercy capacity rebalancing (ADR 0095)

- **Status:** Planned, not started. The owner approved the design on 2026-11-06. Implement
  one bounded slice at a time; the next free migration, schema 40, ADR 0095.
- **Requirement IDs:** proposed `REQ-SESS-020` (capacity profile and session ceiling),
  `REQ-SESS-021` (mercy preview/apply/undo), `REQ-SESS-022` (automatic mercy). Add them to
  the product brief when the first slice starts.

### Slice 20 — Mercy core

- Objective: deliver on-demand mercy — a per-user capacity profile, the weighted cost
  model, the horizon optimizer, preview/apply/undo, the shared Mercy window, and capacity
  enforcement in sessions.
- Requirement IDs / ADRs: REQ-SESS-020, REQ-SESS-021; ADR 0095 (primary), 0012, 0013,
  0018, 0019, 0045, 0091, 0093.
- Dependencies: unified Reschedule (ADR 0093) merged or its `card_schedule_changes` shape
  stable; migration `0037` head; `fsrs_core` retrievability through the app adapter; the
  OpenAPI/client regeneration order.
- Affected modules/interfaces: new `modules/mercy/{service,optimizer,schemas,api,ports}.py`;
  `modules/content/{schemas,service,api}.py` settings;
  `infrastructure/content/{models,repositories,unit_of_work,browser_index}.py`;
  `infrastructure/fsrs_adapter/repositories.py` (batched retrievability and the user-level
  capacity claim); `modules/sessions/{service,queue}.py` effective allowance;
  `infrastructure/database/schema.py`; `apps/workbench/src/shell/mercy/*`,
  `panels/settings/MercySettingsSection.tsx`,
  `panels/browse/{BrowseRowMenu.tsx,rowMenuModel.ts}`,
  `panels/quickSearch/QuickSearchPanel.tsx`, Browse/Review menu entry points;
  `packages/api-client`.
- In scope: the three capacity layers and the nested settings object; effective review
  allowance `min(preset, remaining capacity)`; learning first, then reviews, then new; the
  cost model (`λ = 0.2`, priority weight); postpone, advance, and hybrid spillover passes;
  residual overdue reporting; preview/apply/undo; `run_id` on `card_schedule_changes` and
  `mercy_runs`; Pos only for NULL `run_id` and the projection rebuild; the Mercy window
  with the capacity editor; the right-click entry points in Browse and Quick Search with
  Selected cards / Whole collection scope (Quick Search note IDs resolve server-side);
  the help topic.
- Out of scope: automatic mode (slice 21); per-deck capacity; sibling dispersion;
  long-run workload modeling; exam-plan integration (mercy stays blocked while a plan is
  active).
- Acceptance criteria: capacity is enforced by sessions and reflected in the preview;
  every day in the planning window is at or below capacity or is reported as residual; only
  `cards.due` changes; no FSRS state or review log changes; manual Reschedule still
  increments Pos and mercy does not; undo restores eligible cards and reports partials; an
  active exam plan returns a conflict for preview/apply; right-clicking in Browse or Quick
  Search opens the window scoped to the selection, the Whole collection toggle recomputes,
  and non-selected cards remain fixed demand; ordering and tie-breaks are deterministic;
  every row and query is user-scoped; the migration round-trips.
- Tests: unit — cost, priority weighting, advance bound, spillover, residual, determinism;
  integration — settings and capacity resolution, preview/apply/undo, concurrency skip,
  Pos/projection, plan conflict, migration `0040`; workbench — pure math, dialog, settings
  section, row/Quick Search menu items, scope switch; e2e — right-click in Browse and Quick
  Search, configure capacity, preview, apply, undo; docs gate and the gated PostgreSQL
  suite.
- Verification commands: `pnpm ci:backend`, `pnpm ci:frontend`; `pnpm ci:postgres` when
  `TEST_POSTGRES_URL` is set; focused Playwright; migration round-trip; documentation
  test.
- Documentation/migration updates: ADR 0095; `docs/architecture/{scheduling,database,
  workbench}.md`; new `docs/help/mercy.md` and the `HelpTopic` union; `docs/README.md`;
  `docs/decisions/README.md`; this roadmap; OpenAPI snapshot and generated client.
- Evidence: none yet.
- Status: Planned.

### Slice 21 — Mercy automatic mode

- Objective: add opt-in automatic mercy — settings toggles and thresholds, an idempotent
  auto endpoint, the first-open trigger, the banner/history/undo surface, cooldown, and the
  structural-deficit guard.
- Requirement IDs / ADRs: REQ-SESS-022; ADR 0095, 0019, 0045.
- Dependencies: slice 20.
- Affected modules/interfaces: `modules/mercy/{api,service}.py`; the workbench app
  startup/status path and `shell/mercy/*`; `panels/settings/MercySettingsSection.tsx`;
  `packages/api-client`.
- In scope: auto off by default; the threshold formula (10 cards, 5% of demand, 5%
  improvement, one run per study day, 3-day cooldown with 1.25× growth, three consecutive
  runs then a capacity warning); the no-op/hint response; the visible banner with undo; run
  history; exam-plan and active-session behavior.
- Out of scope: a background worker or scheduler; OS notifications; automatic capacity
  changes.
- Acceptance criteria: auto never runs with an active plan; it is idempotent per study
  day; it applies only when eligible; the banner and history make every run visible and
  undoable; a no-op is silent except for an optional hint; the structural guard stops
  repeated daily moves.
- Tests: integration — eligibility, cooldown, idempotency, plan block, undo; workbench —
  startup call and banner; e2e — enable auto, next-day trigger, no-op.
- Verification commands: as slice 20; add the focused auto e2e flow.
- Documentation/migration updates: `docs/architecture/{scheduling,workbench}.md`;
  `docs/help/mercy.md`; `docs/testing.md`; this roadmap. No further migration.
- Evidence: none yet.
- Status: Planned.

## Planned slices 22–24 — Review-log storage compaction (ADR 0142)

- **Status:** Slices 22–24 delivered 2026-11-13. The owner approved the program on
  2026-11-13 with an explicit approval gate after each slice. Final migration
  `0046_review_log_id_blob`, schema 44; ADRs 0142 and 0144.
- **Requirement IDs:** proposed `REQ-STORAGE-001` (lossless compaction), `REQ-STORAGE-002`
  (size target), `REQ-STORAGE-003` (no query regression), `REQ-STORAGE-004`
  (backup/rollback and exact downgrade).

### Slice 22 — Review-log benchmark harness (delivered 2026-11-13)

- Objective: make the review-log size and query gates reproducible before any schema change.
- Requirement IDs / ADRs: REQ-STORAGE-001, REQ-STORAGE-003; ADR 0142 (program).
- Dependencies: schema 42, Alembic head `0044_long_note_tags`.
- Affected modules/interfaces: new `apps/api/scripts/benchmark_review_logs.py`; new
  `apps/api/tests/integration/test_review_log_benchmark.py`; roadmap and ownership.
- In scope: deterministic 146,000-log fixture at an explicit Alembic revision; `dbstat`
  per-table/index measurement with a logical fallback; query plans and p50/p95 for daily
  counts, retention grouping, card history, a 30-day user window, and the 500-card browser
  aggregate; `compare` and `uuid-closure` reports. Read-only measurement.
- Out of scope: production code, schema, API, or migration changes.
- Acceptance criteria: three builds reproduce the baseline within 1%; the measured baseline
  is ~848 B/log and ~123.8 MB/year; query plans and p95 are captured; `measure` leaves the
  database byte-identical; the UUID closure is reported.
- Tests: integration — deterministic build, read-only measure, query plans, compare gates,
  UUID closure.
- Verification commands: `cd apps/api && uv run ruff check . && uv run mypy src`; `uv run
  pytest tests/integration/test_review_log_benchmark.py -q`; `pnpm docs:check`.
- Documentation/migration updates: this roadmap, ownership, and a delivered slice record.
  No ADR or migration.
- Evidence: `848.12 B/log`, `123.83 MB/year`, three identical 146k builds (0.0% spread);
  query and UUID-closure evidence in
  [the slice record](slices/2026-11-13-review-log-benchmark.md).
- Status: Delivered 2026-11-13.

### Slice 23 — Lossless local encodings and merged index (delivered 2026-11-13)

- Objective: reduce `review_logs` to ~672 B/log (~98 MB/year) without changing a logical
  value or external response.
- Requirement IDs / ADRs: REQ-STORAGE-001, REQ-STORAGE-002, REQ-STORAGE-003,
  REQ-STORAGE-004; ADR 0142.
- Dependencies: slice 22; measured baseline and approved size/query gates.
- Affected modules/interfaces: `infrastructure/fsrs_adapter/{types,models,mappers}.py`;
  `infrastructure/content/browser_index.py`; `infrastructure/database/schema.py`; migration
  `0045_review_log_compact`; store, migration, desktop, maintenance, transfer, and PostgreSQL
  tests; `docs/architecture/database.md`; `docs/testing.md`.
- In scope: `UtcDateTimeMicros`, `StudyDayInt`, and `RetentionSourceCode`; epoch-microsecond
  timestamps and integer study days; integer retention source; merged
  `(user, preset, study_day, state_before, rating)` index; SQLite copy-swap migration with
  exact row equality; PostgreSQL in-place retention-type/index changes; historical-migration
  compatibility; schema 43.
- Out of scope: UUID storage changes; dropping the history index; float32 or retention
  quantization; `VACUUM`.
- Acceptance criteria: every logical value identical before/after and after downgrade;
  `foreign_key_check` empty; size ≤679 B/log, table ≤285 B/log, annual ≤99 MB, ≥20% below
  baseline; query p95 within the approved ceilings and ≤1.2× baseline; migration ≤30 s on
  146k rows; OpenAPI snapshot unchanged; pre-migration backup and restore drill pass.
- Tests: migration `0045` row-for-row equality and downgrade; SQLite store edge cases;
  PostgreSQL store; current-reader compatibility against schema-42 storage; schema-version
  updates.
- Verification commands: `pnpm ci:backend`, `pnpm ci:frontend`, `pnpm docs:check`,
  `pnpm openapi:export` with an empty generated diff, `pnpm ci:postgres` when configured;
  focused migration and store pytest commands from the program plan.
- Documentation/migration updates: ADR 0142; `docs/architecture/database.md`;
  `docs/testing.md`; schema 43; delivered slice record.
- Evidence: 146k fixture measured 676.06 B/log and 98.71 MB/year (20.3% below the 848.12
  B/log schema-42 baseline); all approved query gates pass; pre-migration backup and restore
  drill preserved 178/178 logs. Details in
  [the slice record](slices/2026-11-13-review-log-compact.md).
- Status: Delivered 2026-11-13.

### Slice 24 — `log_id` as a 16-byte BLOB (delivered 2026-11-13)

- Objective: recover the remaining ~7% by storing log identity as raw bytes on SQLite
  across the three tables that carry it.
- Requirement IDs / ADRs: REQ-STORAGE-001, REQ-STORAGE-002, REQ-STORAGE-003,
  REQ-STORAGE-004; ADR 0142.
- Dependencies: slice 23.
- Affected modules/interfaces: `review_logs.log_id`, `review_session_items.log_id`,
  `card_presentations.review_log_id`; new `UuidBlob` type; migration
  `0046_review_log_id_blob`; schema 44; session/presentation and PostgreSQL tests.
- In scope: `LargeBinary(16)` on SQLite and native UUID on PostgreSQL; three-table copy-swap
  migration; canonical-hex audit; NULL preservation; ordering proof; schema 44.
- Out of scope: `user_id`, `card_id`, `preset_id` or other UUID columns; library-wide UUID
  conversion; index drops.
- Acceptance criteria: ≤630 B/log and ≥6% additional reduction vs slice 23; annual ≤92 MB;
  ≥25% cumulative; exact downgrade; both child FKs enforced; cursor order identical; all
  slice 23 gates still pass.
- Tests: migration `0046` equality and downgrade; 10k-UUID ordering property; session and
  presentation link round trips; PostgreSQL suite.
- Verification commands: the slice 23 matrix plus focused session/presentation tests.
- Documentation/migration updates: ADR 0144; `docs/architecture/database.md`; schema 44;
  delivered slice record.
- Evidence: 146k fixture measured 619.79 B/log and 90.49 MB/year (26.9% below the 848.12
  B/log schema-42 baseline, 8.3% below Slice 1); all query gates pass; the pre-migration
  drill preserved 178/178 logs. Details in
  [the slice record](slices/2026-11-13-review-log-id-blob.md).
- Status: Delivered 2026-11-13.

## Deferred to later slices

- Master/student synchronization and a record-scoped access token for external editing (design:
  `docs/architecture/synchronization.md`; scoped user-requested export is delivered in slice 19).
- Hosted webapp static serving (nginx/compose web service) and a strict hosted CSP.
- Hosted PostgreSQL backup automation, backup encryption, and automatic offsite copies.
  Manual external copies now have a reminder (Slice 30, ADR 0119); the app still never
  writes to an external location by itself.
- CSV duplicate handling and JSON import into non-empty libraries are now delivered by
  Slice 16 (ADR 0052); the legacy `option_columns` API remains for pre-0046 custom MC types.
- A fuzzy typed-answer policy.
- OAuth, email verification and email-based reset, refresh-token rotation, and
  account-deactivation UI.
- Per-user browser layout scoping (accounts on one browser currently share the layout key).
- Opening an arbitrary library file and restoring from the browser/hosted client.
- **Fast Add follow-ups (proposed, unscheduled; ADR 0073/0075/0082).** Deliberately outside
  the delivered slice:
  - An OS-level global hotkey through Tauri, so a capture can start while the window is
    unfocused. The delivered `Ctrl/Cmd+Alt+N` is application-scoped.
  - More entry points that pass their context deck: the Overview **Add note** action,
    Browse and Review toolbar actions, and a deck-row **Add note here** context-menu item.
  - A one-step undo after a save, using the existing soft-delete note path and a transient
    inline or status-bar action.
  - A full note-type picker inside Fast Add beyond the marked quick types, and authoring
    Multiple Choice there.
  - A duplicate hint before saving. `ContentService.preview_note` already computes
    `duplicate_note_id`, but no HTTP route exposes it.
  - Tag autocomplete in the Tags field from `GET /v1/tags` (the dialog currently accepts
    free-form comma-separated tags only).
  - A searchable deck combobox for very large deck trees; the native selector is fine for
    normal libraries.
  - Index refresh after save, or background indexing, so suggestions learn from recent
    notes. Today suggestions use only explicitly indexed notes.
- **Workbench bundle weight (measured 2026-11-18).** The Vite reporter's ">500 kB" warning
  names only the entry chunk (965 kB minified / 258 kB gzip): `react-dom`, `dockview-core`,
  the workbench shell, and `zod`, all required to paint the first frame. It is expected
  output, and on desktop Tauri serves it from local disk over `tauri://localhost`, so it
  needs no fix. Do not raise `chunkSizeWarningLimit`; the warning is the tripwire for a
  panel losing its lazy import. The one avoidable cost is the assistant surface: the
  secondary sidebar starts closed but statically imports `AssistantChat`, which preloads
  the markdown stack (`lib`, 180 kB / 54 kB gzip) on every launch. Move it behind the
  existing lazy-panel pattern when hosted-webapp cold load starts to matter. This reduces
  first paint by roughly 60 kB gzip but does not silence the warning.
- Other product-driven items remain in Open decisions.

## Open decisions

- **FTS browser escalation** — the SQL/card projections from ADRs 0076–0077 are delivered;
  the remaining proposal is SQLite FTS5 trigram plus PostgreSQL `pg_trgm` behind one port,
  triggered by >250k cards or Browse p95 above 250 ms. See the search entry above.
- **Priority-weighted random curve** — pin the final curve shape; ADR 0025 settles the
  effective-weight model and ADR 0017's off/within-band/exploration modes remain.
- **Display-order queue application** — ADR 0026 accepts the five preset defaults; the queue
  still uses ADR 0012/0017 ordering until its dedicated wave.
- **Easy Days** — waits for `fsrs_core` weekday-load support. Manual burying is implemented
  by ADR 0028; automatic sibling burying remains with the display-order wave.
- **Preset reassignment flow** — removal stays blocked while a preset is in use; a guided
  "reassign decks, then remove" flow is future work.
- **Postpone-driven priority** — the per-card `postponed_count` is now recorded
  transactionally (ADR 0091/0093). Automatically adjusting priority from repeated
  postponements as a neglect signal is pending validation and is not implemented.
- **Mercy** — capacity-aware horizon rebalancing is designed in ADR 0095 and planned as
  slices 20–21 below. It supersedes the per-card relative-delay note originally deferred
  under unified Reschedule (ADR 0093). Mercy is unavailable while an exam plan is active.
- Percentile tie handling and the reference-scope selector.
- Session history UI and optional session names.
- How multiple library files keep distinct library IDs (the local profile is created lazily).
- Presentation-row retention for multiple choice.
- ~~PyInstaller sidecar vs bundled Python~~ — resolved by ADR 0022 (PyInstaller one-dir
  shipped as a Tauri bundle resource).
- CSV duplicate handling/idempotency and whether JSON import should ignore soft-deleted rows.
- Backup encryption, offsite copies, scheduled snapshots while the app runs, and hosted
  PostgreSQL automation (backup folder and daily retention are delivered by ADR 0115).
- Menu bar and full keyboard map once File/Edit/View actions exist.

## Guardrails

- Never modify `fsrs-full` or `learning-app`; add `fsrs-exam-optimizer` when it becomes a
  dependency.
- Never reimplement FSRS math or planning logic.
- Never fabricate reviews or plan writes into card state.
- Desired retention is the only retention field; card-level always wins.
- Priority and session ordering never mutate FSRS state or due dates.
- Do not use `QueueService` for session counts; use the app’s `SessionQueueService`.
- Ahead/filtered logs are real logs, excluded from daily allowances at the claim level,
  and tagged via `review_session_items`.
- Randomization changes order only; it never changes the selected set or plan coverage.
- Every row is user-scoped; no cross-user queries.
- Portable SQLAlchemy types and UTC storage only.
- Every `docs/` document is indexed; the documentation test is part of the backend gate.
- One bounded slice at a time, tests with code, docs updated when contracts change.
