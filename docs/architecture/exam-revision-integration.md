---
title: "exam_revision integration"
summary: "The app-owned fsrs_cards side of the exam_revision integration: data mapping, capacity precedence, persistence, plan-aware queue, and verification."
status: "Active"
date: "2026-11-07"
---

# exam_revision integration

- **Status:** Active integration guide for this repository. Governed by
  [`SDLC-GOVERNANCE.md`](../SDLC-GOVERNANCE.md).
- **Date:** 2026-11-07
- **Related:** [ADR 0006](../decisions/0006-exam-revision-boundary.md),
  [ADR 0019](../decisions/0019-statistics-and-plan-staleness.md),
  [ADR 0020](../decisions/0020-exam-priority-versus-user-priority.md),
  [ADR 0056](../decisions/0056-study-mode-selector.md),
  [Scheduling](scheduling.md), [Testing](../testing.md).

This document owns the `fsrs_cards` side of the `exam_revision` integration:
data mapping, request construction, capacity precedence, persistence, the
plan-aware queue, workbench defaults, and verification. `exam_revision` owns the
library contract; its documentation is authoritative for the library surface.

## 1. Ownership and boundaries

- **`fsrs_cards` owns the integration**: SQLite/PostgreSQL persistence, HTTP,
  the workbench, the review queue, defaults, and integration tests.
- **`exam_revision` is an editable path dependency**: read-only from this
  repository. Never modify, vendor, fork, or patch it. A required library change
  is made in `exam_revision` under its own governance and then pinned/updated
  deliberately.
- **Planning logic stays in the library.** Do not reimplement assignment,
  capacity learning, feasibility, or forecasting in `fsrs_cards`.
- The plan is a **forecast**. Actual reviews always go through
  `ReviewService`; plans never write cards, `due`, or review logs.
- The dependency direction is one-way: `fsrs_cards → exam_revision → fsrs-full`.

## 2. Where the integration lives

| Area | Path |
|---|---|
| HTTP and command/result schemas | `apps/api/src/fsrs_cards_api/modules/planning/` (`api.py`, `schemas.py`, `service.py`, `models.py`, `errors.py`) |
| SQLite reader and plan repository | `apps/api/src/fsrs_cards_api/infrastructure/planning/` (`reader.py`, `repositories.py`, `serialization.py`) |
| Plan tables and migration | `apps/api/migrations/versions/0006_planning.py` |
| Workbench planner | `apps/workbench/src/panels/planner/` |
| Integration tests | `apps/api/tests/integration/planning/` |
| Boundary and staleness decisions | ADR 0006, ADR 0019, ADR 0020, ADR 0056 |

## 3. Library surface to read before changing

Read these in the sibling package (paths are relative to the workspace, not
links inside this repository):

- `../Kuremo/exam_revision/CLAUDE.md` — commands and invariants.
- `../Kuremo/exam_revision/docs/architecture.md` — layers, ports, data flow,
  time handling.
- `../Kuremo/exam_revision/docs/api.md` — `PlanRequest`, `PlanResult`,
  `Planner`, the capacity curve, and CLI.
- `../Kuremo/exam_revision/docs/campaign-mode.md` — proposed campaign capacity
  mode and the evidence. **Proposed, not implemented in v1.**
- `../Kuremo/exam_revision/docs/decisions/ADR-0016-campaign-capacity-mode.md` —
  the proposed campaign decision.

The integration uses:

- `PlanningReader` — `get_cards`, `get_settings`, `get_presets`, `list_reviews`.
- `PlanRepository` — append-only plans, versions, observations.
- `RetrievalModel` — `FsrsRetrievalModel` with the relevant presets.
- `Planner` — `generate_plan`, `replan`, `forecast`, `capacity_curve`.
- `PlanRequest` / `PlanResult` / `Plan` / `CapacityCurve`.

## 4. Data mapping

| `fsrs_cards` source | `exam_revision` / `fsrs_core` type | Notes |
|---|---|---|
| Card rows | `fsrs_core.domain.card.Card` | User-scoped. Preserve state, stability, difficulty, due, last_review, reps, lapses, preset. |
| User settings | `fsrs_core.domain.settings.UserSettings` | Timezone and day-start hour. Study days come from this calendar. |
| Scheduling presets | `fsrs_core.domain.preset.SchedulingPreset` | All presets referenced by in-scope cards must be available to `FsrsRetrievalModel`. |
| Review logs | `fsrs_core.domain.review_log.ReviewLog` | Used for capacity and replan completion. Review-state reviews drive capacity. |
| Deck/tag/card scope | `RevisionScope` plus reader filtering | Deck subtrees and tags are resolved app-side; the planner never inspects app tables. |
| Capacity observations | `CapacityObservation` | Persisted through `PlanRepository`; user-scoped. |
| Plan and request | `Plan`, `PlanRequest` | Persist the full JSON plus normalized rows. |
| Plan summary | `PlanResult` summary | Feasibility, gap, warnings, options, all-good forecast. |

Rules:

- Every read and write is `user_id`-scoped. No cross-user queries.
- Store UTC instants plus the already-computed study day; never re-derive
  timezone or day-start rules in SQL or the frontend.
- Never fabricate cards, reviews, or memory state.

## 5. Building the request

`PlanRequest` is documented in `../Kuremo/exam_revision/docs/api.md`. The
integration must be explicit about these fields:

- **Target**: `target_at` is an absolute instant; `target_timezone` is display
  metadata. Study days always follow the user's settings calendar. Construct the
  target instant in the user's settings timezone, not implicitly in the browser
  timezone.
- **Window**: provide `start_day` or `available_days`, never both.
  `available_days` is the study-day window; the target study day is excluded
  unless `include_target_day=True`.
- **Rest days**: `blackout_before_target_days` is a trailing count resolved to
  concrete blackout days. The window includes blackout days: 22 days with 2
  blackouts is 20 working days; 20 days with 2 blackouts is 18.
- **Session time**: `session_time_local` must map to the requested study day
  under the user's settings; the planner rejects a session that belongs to the
  previous study day.
- **Target retention**: an objective, not a promise. With no target, an effort
  measure is required.
- **Scope**: preset ids, card ids, tags, exclusions, deck resolution, and
  `include_new_cards`. Deck/tag filtering is the app's job.
- **Capacity**: see §6. This is the most error-prone field.
- **Second passes, priority, failure policy, post-deadline policy**: currently
  recorded; assignment uses equal priority and expected-mean ordering in v1.

## 6. Capacity precedence and defaults

The library's current hierarchy is:

1. `time_per_day_minutes` is the declared time budget and **wins**.
2. Otherwise, valid review history wins, and `max_reviews_per_day` only caps it.
3. `max_reviews_per_day` becomes the declared capacity only when there is no
   usable history.

Two consequences the integration must not hide:

- **A max-reviews field is a ceiling, not a target.** With 60 minutes/day at the
  default 8 s/review, the plan uses 450 reviews/day; a `max_reviews_per_day=500`
  cannot raise it. To make 500 the effective capacity, send a time budget that
  converts to at least 500 (about 67 minutes at 8 s/review) or send
  `time_per_day_minutes=None` and let the max/observed capacity apply.
- **With months of history, removing the time budget does not force the max.**
  Observed throughput wins and the max caps it. If the learner expects exactly
  500/day, the request semantics must be made explicit; the current library has
  no "declared target reps" mode.

Current integration defaults that differ from a dedicated campaign:

| Setting | Current default | Campaign expectation |
|---|---|---|
| Target retention | 0.9 in schema and workbench | e.g. 0.8, chosen from the capacity curve |
| Time per day | 60 minutes, always sent by the workbench | no always-on time budget in campaign mode |
| Max reviews/day | optional, blank | the learner's starting estimate or ceiling |
| Include NEW cards | API default false, workbench default true | REVIEW-only for a review campaign |
| Second passes | true | explicit choice |
| Days available | includes blackout days | state 22 for 20 working days + 2 rest |

The proposed campaign mode (`initial_reviews_per_day` separate from an optional
`max_reviews_per_day`, sprint-only progressive median, fixed-target simulation)
is **not implemented in `exam_revision` v1**. Do not wire it, document it as
shipped, or expose it in the workbench until the library implements it and this
guide is updated. The library's `docs/campaign-mode.md` is the design record.

## 7. Capacity curve

- `Planner.capacity_curve(request, step_fraction=0.05, target_retention=None)`
  returns a `CapacityCurve`; `generate_plan(..., include_capacity_curve=True)`
  attaches it to `PlanResult.capacity_curve`.
- Each point reports reviews/day, total reviews, coverage, mean, median, p10,
  share at target, minutes/day, and gain. It is fixed-target analysis.
- The curve is **not persisted** by the current plan summary. To expose it, add
  a summary field and an API/UI surface deliberately; do not assume it is stored
  in the plan row.
- Use it to let the learner choose a target from expected recall, not to silently
  change the target.

## 8. Persistence

- Persist the full `PlanRequest` and `Plan` as versioned JSON plus normalized
  rows; the plan is append-only. A correction is a new version with a reason and
  a diff.
- Persist capacity observations user-scoped.
- Persist the result summary (feasible, gap, warnings, options, all-good
  forecast) so the latest-plan read does not recompute.
- Never write cards, `due`, stability, difficulty, reps, lapses, or review logs.
- Staleness: a filtered review marks the latest plan stale; an ahead review marks
  it stale when the card is outside the plan or its original due day differs from
  the earliest planned day. The user chooses continue or replan; no automatic
  replan.

## 9. Plan-aware queue

The plan is a forecast until the queue follows it:

- ADR 0020 decides **plan-first**: the plan's card/day coverage is authoritative
  for session construction; user priority orders within the planned day and
  fills spare capacity; it never removes a planned card or moves coverage.
- ADR 0056's "Exam optimized" selector is **dormant**. It changes no queue,
  allowance, due date, card, or review log today. Queues still follow FSRS due
  dates.
- To make exam mode real, the queue must present the planned cards for the day
  first, allow the learner to continue past the daily plan target, record the
  extra reviews, and replan the remaining days. The plan's daily count is a
  target, not a hard review limit.
- Do not claim plan-aware behavior until this slice lands and has tests.

## 10. Workbench

- The planner panel currently renders each day's **review count and minutes**,
  not the planned cards. The API response contains the planned card IDs,
  reasons, and predicted recalls; expose them in the panel before calling the
  plan actionable.
- The workbench defaults are 0.9 target, 60 minutes/day, NEW cards on, second
  passes on. These are not campaign defaults; change them deliberately and
  document the choice.
- The target datetime input is browser-local. Convert it using the user's
  settings timezone, not the browser's implicit timezone; `target_timezone` is
  metadata, not the study-day calendar.
- The "days available" field includes blackout days; keep the hint explicit.

## 11. Verification

After any integration change:

- Run the library's own suite when the dependency changes: in
  `../Kuremo/exam_revision`, `uv run ruff check .`, `uv run mypy src`, and
  `uv run pytest` (or the fast suite during iteration).
- Run this repository's planning tests:
  `uv run pytest tests/integration/planning`.
- Run the documentation integrity test:
  `uv run pytest tests/architecture/test_documentation.py`.
- Run the full local gate: `pnpm ci:backend` and `pnpm ci:frontend` (and
  `pnpm ci:postgres` when the PostgreSQL suite is in scope).

Add or update tests for:

- capacity precedence: time budget vs max vs observed history;
- the 22-day window with 2 trailing blackouts = 20 working days;
- full request/plan persistence, versioning, and append-only behavior;
- staleness on filtered and ahead reviews;
- capacity curve exposure, if surfaced;
- plan-aware queue ordering, if implemented;
- workbench defaults and the target-timezone conversion.

Use deterministic clocks, seeds, and fixtures. Do not claim the plan is active
until the queue tests prove it.

## 12. Upgrading exam_revision

1. Read the sibling's `CLAUDE.md`, `docs/architecture.md`, `docs/api.md`,
   `docs/campaign-mode.md`, and the relevant ADRs.
2. Review the sibling's commit history and tests for behavior changes.
3. Update the editable path or pinned commit deliberately; run `uv lock` for the
   app.
4. Run the sibling's tests and this repository's planning tests.
5. Record the new version/commit and any behavior changes in the slice record.
6. Never patch the sibling from this repository. If a library change is needed,
   make it under the sibling's governance and pin it.

## 13. Current status and gaps

| Area | Status |
|---|---|
| Planning ports, plans, versions, summaries, observations | Implemented |
| Replan, diffs, staleness, stale resolution | Implemented |
| Capacity curve in the library | Implemented |
| Capacity curve in the API, summary, and workbench | Not exposed |
| Campaign capacity mode | Proposed in the library; not implemented |
| Plan-aware queue (ADR 0020) | Pending; ADR 0056 mode is dormant |
| Planned cards in the planner UI | API has the data; the panel shows counts only |
| Campaign defaults | 0.9 target, 60 minutes, NEW on; not aligned |
| Target-time conversion | Browser-local; needs settings-timezone handling |

## References

- [Scheduling and planning](scheduling.md) — current deadline-planning behavior.
- [ADR 0006](../decisions/0006-exam-revision-boundary.md) — library boundary and
  persistence.
- [ADR 0019](../decisions/0019-statistics-and-plan-staleness.md) — staleness.
- [ADR 0020](../decisions/0020-exam-priority-versus-user-priority.md) — plan-first
  queue.
- [ADR 0056](../decisions/0056-study-mode-selector.md) — dormant exam mode.
- [Testing](../testing.md) — local gates and coverage expectations.
- `../Kuremo/exam_revision/docs/api.md` — library request/result contract.
- `../Kuremo/exam_revision/docs/campaign-mode.md` — proposed campaign mode.
