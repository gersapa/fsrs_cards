---
title: "Exam optimizer completion — parallel delivery plan"
summary: "Phase 0 contracts, four concurrent tracks, owned paths, shared files, and integration order for the optimizer cadence, planner controls, comparison, and calibration work."
status: "Archived"
date: "2026-11-24"
---

# Exam optimizer completion — parallel delivery plan

- **Archived:** 2026-12-05

- **Status:** Complete; Phase 0 contracts fixed 2026-11-23, integration and pin move finished
  2026-11-24 (app `915acdb`, optimizer `8ac6ed0`).
- **Process:** [SDLC governance](../SDLC-GOVERNANCE.md) and
  [Workstream ownership](../tasks/ownership.md) (ADR 0138).
- **ADRs:** [0181](../decisions/0181-optimizer-cadence-and-rollover.md),
  [0182](../decisions/0182-planner-scenario-controls-and-time-cap-boundary.md),
  [0183](../decisions/0183-four-policy-comparison-surface.md), and
  [0184](../decisions/0184-read-only-calibration-readiness.md).

## Status

- **2026-11-23:** Phase 0 contracts fixed and the four workstreams opened.
- **Track D (calibration):** delivered in the working tree — `observations.py`, the
  `calibrate_exam_model.py` script, and 21 passing unit/integration tests; import boundaries
  pass. No shared-file change.
- **Track B (controls):** delivered in the working tree — per-date/total attempt caps,
  allowed/blackout dates, new-card default false, planner form and help; all review-time caps
  removed. 41 backend tests, 11 workbench tests, and the exam-planner E2E pass. The per-date cap
  map is accepted by the API; the pane exposes the scalar daily cap, total cap, dates, and scope.
- **Track C (comparison):** delivered in the working tree — new `exam_compare` module and
  read-only `POST /v1/exam-plans/compare`, adapter re-export, comparison pane section, and 37
  passing backend tests; full mypy is clean. The router, pane section, OpenAPI, generated
  client, and `compareExamPolicies` method are integrated.
- **Track A (cadence):** delivered in the working tree — typed `optimizer_budget`, one-refresh
  start, day rollover, `SessionBudget` in the shell, and passing sessions/Vitest/E2E checks.
- **Integration:** complete. The contract is regenerated and the client applied; later slices
  report `ci:backend` 1333 passed / 7 skipped and `ci:frontend` 1228 workbench tests, with the
  Playwright gates green. App `master` is `915acdb`; optimizer pin `8ac6ed0`.
- **Correction:** app ADR-0182 was corrected for optimizer ADR-0015/0034; review-time caps are
  hidden and Track B was redirected before integration.

## Tracks

| Track | Scope | ADR | Owned paths (write) |
|---|---|---|---|
| **A — cadence** | One-refresh start, day rollover, typed session budget, queue preview | 0181 | `modules/sessions/service.py`, `modules/sessions/schemas.py`, `modules/sessions/api.py`, `infrastructure/reviews/service.py`; `apps/workbench/src/shell/sidebar/StudyModeHeader.tsx`, `shell/sidebar/SessionBudget.tsx`, `shell/studyModePlan.ts`; tests and E2E listed below |
| **B — controls** | Per-date/total attempt caps, allowed/blackout dates, new-card alignment, planner form (review-time caps stay hidden) | 0182 | `modules/exam_planning/` (schemas, models, api, service); `infrastructure/exam_optimizer/scenario.py`; `apps/workbench/src/panels/examPlanner/examPlannerModel.ts`, `ExamPlannerPanel.tsx`; tests and E2E |
| **C — comparison** | Read-only four-policy comparison route and pane section | 0183 | New `modules/exam_compare/`; new `infrastructure/exam_optimizer/comparison.py`; new `apps/workbench/src/panels/examPlanner/PolicyComparisonSection.tsx`; new tests |
| **D — calibration** | Reset-safe observation builder and read-only readiness report | 0184 | New `infrastructure/exam_optimizer/observations.py`; new `apps/api/scripts/calibrate_exam_model.py`; new tests |

The deferred **hosted PostgreSQL all-attempt ledger** (item 6) is not in this parallel
window: it needs the only migration and shares the session cap hook with A. It follows A as its
own slice.

## Phase 0 contract decisions

### A — session budget

- Add `SessionSummaryOut.optimizer_budget: OptimizerSessionBudgetOut | None`:

  ```text
  OptimizerSessionBudgetOut
    plan_id: UUID | None
    study_day: str          # ISO date
    attempt_cap: int
    attempts_used: int
    remaining: int
  ```

  Populate it from `settings_json["optimizer"]` for `mode == "optimizer"`; `null` otherwise.
  `attempts_used` is the stored counter the commit hook already maintains.
- No new route. The workbench uses `GET /v1/sessions/active`,
  `POST /v1/sessions/{id}/end` with `reason="optimizer_rollover"`, `POST /v1/sessions` with
  `optimizer: true`, `GET /v1/exam-plans/latest`, and
  `POST /v1/exam-plans/{id}/rolling-replan`.
- One refresh on start: only when the latest plan is stale, has no `next_action`, or has
  `budget.remaining == 0`. One attempt, then fall back with the existing typed reasons.
- The pending-queue preview uses the existing `SessionStateOut.items` (status `planned`,
  ordinal order). No backend queue endpoint.

### B — planner request

- `CreateExamPlanSchema` and `CreateExamPlanCommand` add:

  ```text
  daily_attempt_caps: dict[date, int] | None
  ```

  `total_attempt_cap`, `allowed_study_dates`, and `blackout_dates` already exist and are
  exposed through the planner form. `include_new_cards` defaults to `false`; the adapter keeps
  `NewCardPolicy(mode="none")`. The control is documented as "the optimizer does not introduce
  new cards" and does not add a new policy.
- `ExamPlanRequest` and `build_exam_scenario` pass the per-date map into `ExamScenario`.
  `daily_attempt_caps` wins over `daily_attempt_cap` when present.
- **Review-time caps are hidden.** Per optimizer ADR-0015/0034, do not add
  `daily_time_cap_seconds` or `total_time_cap_seconds` to the API, command, request, scenario,
  planner form, or help. The optimizer's `work_unit_budget`/`deadline_seconds` are evaluation
  budgets and are not part of this slice.
- The plan view maps only fields the optimizer result exposes; time allowed/used, when shown in
  the comparison surface, is labeled optimizer/evaluation time.

### C — comparison endpoint

- New module `modules/exam_compare/` with its own router. The integrator adds
  `application.include_router(exam_compare_router)` in `app_factory.py`.
- `POST /v1/exam-plans/compare`, read-only, response `PolicyComparisonOut`:

  ```text
  run_id: str
  scenario_id: str
  snapshot_fingerprint: str
  policies: list[str]
  primary_comparison: str
  warnings: list[str]
  payload: dict[str, Any]     # the neutral comparison payload
  ```

- Request: the plan request fields plus `policies` (default all four),
  `evaluation_rollouts` (default 10, 1–1000), `search_rollouts` (default 1, 1–20),
  `search_seed`, and `evaluation_seed` (default 0).
- The service calls `compare_for_user` and never persists.
- The pane section runs only on an explicit **Compare policies** action and shows the four
  policies, primary `E_D − E_B`, uncertainty, allowed/used attempts and time, and warnings.

### D — calibration report

- `read_observations` returns the optimizer's `ReviewObservation` sequence plus episodes,
  counts, reset boundaries, and warnings. Use `sort_observations` and
  `split_reset_episodes`; never reimplement them.
- The CLI writes a JSON report; `source="real"` is a readiness label only. Personalized
  fitting is opt-in and sample-gated (ADR 0188/0190), not a readiness claim. A synthetic
  fixture may exercise `calibrate_grade_model(source="synthetic")`.
- No writes, no API, no schema change.

## Shared files (integrator only)

`docs/contracts/openapi.v1.json`, `packages/api-client/src/generated/schema.d.ts`,
`packages/api-client/src/client.ts`, `apps/api/src/fsrs_cards_api/app_factory.py`,
`apps/api/src/fsrs_cards_api/composition.py`, `docs/tasks/ownership.md`,
`docs/tasks/slice-roadmap.md`, `docs/tasks/delivered-log.md`, `docs/README.md`,
`docs/decisions/README.md`, `apps/workbench/src/panels/examPlanner/ExamPlannerPanel.tsx`
(the one-line C section import), and the help topic when a new surface needs it.
Workstreams report the exact integration change instead of editing these files.

## Integration order

1. **A** — session schema plus shell; no exam-planning edits.
2. **B** — exam-planning contract plus the planner form.
3. **C** — new `exam_compare` router, adapter view, pane section; integrate the router and the
   one-line section import.
4. **D** — observation builder and script; no shared files.
5. Regenerate the contract once after A+B+C:
   `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`, `pnpm client:test`.
6. Run `pnpm docs:generate`, `pnpm docs:check`, and the documentation/ownership/help tests.
7. Run `pnpm ci:backend` and `pnpm ci:frontend`; run the targeted Playwright specs for Study
   Mode, the exam planner, and the comparison section.
8. Close the four workstreams, update the roadmap and slice records, commit, merge, and push.
9. Re-verify the optimizer pin against the integrated app, then move
   `FSRS_EXAM_OPTIMIZER_REF` to the verified commit and refresh `apps/api/uv.lock` with
   `uv lock` if the optimizer version changed, together with the SDLC §9.2 update and the
   app HEAD confirmation to the optimizer session for APP-PIN-01E.

## Scoped verification per track

- **A:** `uv run pytest tests/integration/sessions tests/architecture -q`;
  `pnpm workbench:typecheck`; targeted Vitest and `e2e/study-mode.spec.ts`.
- **B:** `uv run pytest tests/integration/exam_planning tests/architecture -q`;
  `pnpm workbench:typecheck`; targeted Vitest and `e2e/exam-planner.spec.ts`.
- **C:** `uv run pytest tests/integration/exam_compare tests/architecture -q`;
  `pnpm workbench:typecheck`; targeted Vitest and `e2e/exam-compare.spec.ts`.
- **D:** `uv run pytest tests/integration/exam_optimizer tests/unit -q`;
  `uv run ruff check .`; `uv run mypy src`.

No track runs the full `ci:backend`/`ci:frontend`; the integrator does that once after merge.
