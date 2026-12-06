---
title: "Closed Workstreams — Late November 2026"
summary: "Closed workstream records from 2026-11-23 through 2026-11-30."
status: "Archived"
date: "2026-11-30"
---

# Closed Workstreams — Late November 2026

- **Status:** Archived; historical workstream records, read-only.
- **Date:** 2026-11-30
- **Archived:** 2026-12-05

Moved out of [Workstream Ownership](../tasks/ownership.md) on 2026-12-05. Read
only when tracing an earlier workstream.

### WS-2026-11-30-revision-planner-simulator

- **Slice:** Revision Simulator on Revision Planner 0.1.0 (ADR 0225)
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/src/fsrs_cards_api/modules/revision_simulator/`
  - `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`
  - `apps/api/{pyproject.toml,uv.lock}`, `apps/desktop/backend/fsrs_cards_api.spec`
  - `scripts/prepare_deploy_context.py`
  - `apps/workbench/src/{panels/revisionSimulator/,charts/charts.tsx,charts/charts.module.css}`
  - `apps/workbench/tests/revisionSimulatorModel.test.ts`, `apps/workbench/e2e/revision-simulator.spec.ts`
  - `packages/api-client/src/client.ts`, `docs/contracts/openapi.v1.json`
  - `docs/{help/revision-simulator.md,decisions/0225-*.md}`
  - `docs/tasks/{slice-roadmap,ownership}.md`
- **Shared files (integrator):** `apps/api/src/fsrs_cards_api/{app_factory,composition,desktop,shared/errors}.py`,
  `apps/api/tests/architecture/test_import_boundaries.py`,
  `docs/architecture/{workbench,overview}.md`, `docs/testing.md`
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm --filter @fsrs-cards/workbench typecheck && pnpm --filter @fsrs-cards/workbench exec vitest run tests/revisionSimulatorModel.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/revision-simulator.spec.ts`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
- **Integration request:** none yet.

### WS-2026-11-30-exam-shell

- **Slice:** Optimizer reset and Exam activity shell (ADR 0223)
- **Owner:** fsrs-cards-exam-shell
- **Status:** closed
- **Integrator:** fsrs-cards-exam-shell
- **Owned paths (write):**
  - `apps/workbench/src/shell/{activities.ts,ActivityBar.tsx,ContextualSidebar.tsx,Workbench.tsx}`
  - `apps/workbench/src/shell/layout/{schema,migrate}.ts`
  - `apps/workbench/src/panels/{revisionScheduler,revisionSimulator}/`
  - `apps/workbench/e2e/{exam.spec.ts,support/activity.ts}`
  - `apps/api/src/fsrs_cards_api/{app_factory,composition,desktop}.py`, `shared/errors.py`
  - `apps/api/tests/architecture/test_help_coverage.py`
  - `docs/{architecture/{workbench,overview}.md,product/PROJECT_BRIEF.md,testing.md,SDLC-GOVERNANCE.md,help/revision-simulator.md}`
- **Scoped verification:**
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/{layout,registry,panelImports,activity,sidebarSelection,sidebarOrder,sidebarStack}.test.ts`
  - `cd apps/api && uv run pytest`
  - `pnpm openapi:export && pnpm client:generate`
- **Integration request:** `feat/exam-shell`; library reset pushed at `d01c614`; docs regenerated.

### WS-2026-11-29-revision-simulator

- **Slice:** Replace the Exam planner with the Revision Simulator (ADR 0215)
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/revision_simulator/`
  - `apps/api/src/fsrs_cards_api/infrastructure/{exam_optimizer,revision_simulator}/`
  - `apps/api/migrations/versions/0065_retire_exam_planner.py`
  - `apps/workbench/src/panels/revisionSimulator/`
  - `apps/api/tests/{unit,integration}/revision_simulator/`
  - `docs/decisions/0215-revision-simulator-replaces-exam-planner.md`
  - `docs/help/revision-simulator.md`
- **Shared files needed (no write):**
  - `apps/api/src/fsrs_cards_api/{composition,app_factory}.py` — integrator: fsrs-cards-revision-simulator
  - `apps/api/src/fsrs_cards_api/shared/errors.py` — integrator: fsrs-cards-revision-simulator
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py` — integrator: fsrs-cards-revision-simulator
  - `apps/workbench/src/shell/{activities,ActivityBar,ContextualSidebar,Workbench,help}.tsx` — integrator: fsrs-cards-revision-simulator
  - `apps/workbench/src/shell/layout/{schema,migrate}.ts` — integrator: fsrs-cards-revision-simulator
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-revision-simulator
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-revision-simulator
  - `docs/tasks/{slice-roadmap,ownership}.md` — integrator: fsrs-cards-revision-simulator
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/revision_simulator tests/integration/revision_simulator tests/integration/test_migration_0065.py tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm client:typecheck && pnpm workbench:typecheck && pnpm workbench:test`
- **Integration request:** Delivered 2026-11-29; migration 0065, the simulator API, the page,
  and the planner removal are covered by the scoped suites and the frontend gate.


### WS-2026-11-26-ad-hoc-review

- **Slice:** Ad-hoc Standard/Forced/Cram review without automatic sessions (ADR 0204)
- **Owner:** fsrs-cards-ad-hoc-review
- **Status:** closed
- **Integrator:** fsrs-cards-ad-hoc-review
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/sessions/`
  - `apps/api/src/fsrs_cards_api/modules/reviews/`
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/`
  - `apps/api/tests/integration/sessions/`
  - `apps/api/tests/integration/reviews/`
  - `apps/workbench/src/shell/adHocReview.ts`
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/panels/quickSearch/`
  - `apps/workbench/src/panels/overview/`
  - `apps/workbench/src/panels/review/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `docs/decisions/0204-ad-hoc-sessionless-review.md`
  - `docs/architecture/scheduling.md`
  - `docs/architecture/workbench.md`
  - `docs/help/browse.md`
  - `docs/help/review.md`
  - `docs/help/decks.md`
- **Shared files needed (no write):**
  - `apps/workbench/src/shell/events.ts` — integrator: fsrs-cards-ad-hoc-review
  - `apps/workbench/src/shell/Workbench.tsx` — integrator: fsrs-cards-ad-hoc-review
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-ad-hoc-review
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-ad-hoc-review
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-ad-hoc-review
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-ad-hoc-review
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-ad-hoc-review
  - `docs/tasks/slices/` — integrator: fsrs-cards-ad-hoc-review
  - `docs/testing.md` — integrator: fsrs-cards-ad-hoc-review
  - `docs/README.md` — integrator: fsrs-cards-ad-hoc-review
  - `docs/decisions/README.md` — integrator: fsrs-cards-ad-hoc-review
  - `CLAUDE.md` — integrator: fsrs-cards-ad-hoc-review
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/sessions tests/integration/reviews tests/architecture/test_ownership.py -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm client:typecheck && pnpm client:test && pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
- **Integration request:** Delivered in commit f3ac92c; ad-hoc queue and Cram suites,
  affected Vitest/Playwright, and `pnpm ci:frontend` pass. Closed 2026-11-26.

### WS-2026-11-24-deck-daily-limits

- **Slice:** Per-deck daily limits and today-only overrides (ADR 0196)
- **Owner:** fsrs-cards-session
- **Status:** closed
- **Integrator:** fsrs-cards-session
- **Owned paths (write):**
  - `apps/api/migrations/versions/0055_deck_daily_limits.py`
  - `apps/api/src/fsrs_cards_api/modules/content/`
  - `apps/api/src/fsrs_cards_api/modules/sessions/`
  - `apps/api/src/fsrs_cards_api/modules/reviews/`
  - `apps/api/src/fsrs_cards_api/modules/statistics/`
  - `apps/api/src/fsrs_cards_api/infrastructure/content/`
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/`
  - `apps/api/src/fsrs_cards_api/infrastructure/sessions/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py`
  - `apps/api/tests/`
  - `apps/workbench/src/panels/deckOptions/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `docs/decisions/0196-deck-daily-limits.md`
  - `docs/tasks/slices/2026-11-24-deck-daily-limits.md`
  - `docs/architecture/scheduling.md`
  - `docs/architecture/database.md`
  - `docs/architecture/workbench.md`
  - `docs/help/decks.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-session
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-session
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-session
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-session
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-session
  - `CLAUDE.md` — integrator: fsrs-cards-session
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/content tests/integration/content tests/unit/sessions tests/integration/sessions tests/integration/statistics tests/integration/transfer tests/unit/import_export -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm client:typecheck && pnpm client:test && pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
- **Integration request:** Delivered in commit 521680f; slice record status Delivered; closed 2026-11-26.

### WS-2026-11-25-live-optimizer-replan

- **Slice:** Reactive optimizer replanning in an active session (ADR 0195)
- **Owner:** fsrs-cards-20
- **Status:** closed
- **Integrator:** fsrs-cards-20
- **Owned paths (write):** `apps/api/src/fsrs_cards_api/modules/{sessions,exam_planning,reviews}/`,
  `apps/api/src/fsrs_cards_api/infrastructure/{sessions,exam_planning}/`,
  `apps/api/tests/{unit/sessions,integration/sessions,integration/exam_planning}/`,
  `apps/workbench/src/shell/optimizerLiveReplan*.ts`,
  `apps/workbench/src/shell/useOptimizerLiveReplan.ts`,
  `apps/workbench/src/shell/{events.ts,Workbench.tsx,sidebar/}`,
  `apps/workbench/src/panels/{review,settings}/`, `apps/workbench/e2e/optimizer-live-replan.spec.ts`,
  `apps/workbench/tests/optimizerLiveReplan*.test.ts`,
  `docs/decisions/0195-live-optimizer-replan.md`, `docs/help/{exam-planner,settings}.md`,
  `docs/architecture/{overview,scheduling,workbench}.md`
- **Integration request:** single-session slice; no cross-workstream request.

### WS-2026-11-24-greedy-v2-last-rating

- **Slice:** Greedy v2 grade model and `last_rating` snapshot (ADR 0193)
- **Owner:** fsrs-cards-greedy-v2
- **Status:** closed
- **Integrator:** fsrs-cards-greedy-v2
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/api/tests/unit/exam_optimizer/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/exam_planning tests/integration/exam_compare tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm ci:frontend`
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** closed 2026-11-24. Passes the grade model to both
  engines, removes the greedy warning, populates `last_rating` from the latest
  review-log rating for learning cards, and moves
  `FSRS_EXAM_OPTIMIZER_REF` to `cd52c05` (`greedy_v2`, 0.2.0). Evidence: the
  slice record.

### WS-2026-11-24-calibration-export-model-store

- **Slice:** Calibration export loading and stored grade models (ADR 0191)
- **Owner:** fsrs-cards-calibration-export
- **Status:** closed
- **Integrator:** fsrs-cards-calibration-export
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_planning/`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/src/fsrs_cards_api/modules/exam_compare/`
  - `apps/api/migrations/versions/0054_exam_grade_models.py`
  - `apps/api/tests/unit/exam_optimizer/`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/workbench/src/panels/examPlanner/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `packages/api-client/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/exam_planning tests/integration/exam_compare tests/integration/test_migrations.py tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** closed 2026-11-24. Adds the local-only export loader
  and `exam_grade_models` store (migration `0054_exam_grade_models`, schema
  51 → 52), the stored-model API and planner controls, and the
  `grade_model_artifact_id` request field. Review rows are never persisted.
  Evidence: the slice record.

### WS-2026-11-23-app-consumption-provenance

- **Slice:** Persisted grade-model provenance and optimizer pin move (ADR 0190)
- **Owner:** fsrs-cards-app-consumption
- **Status:** closed
- **Integrator:** fsrs-cards-app-consumption
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_planning/`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/migrations/versions/0053_exam_plan_grade_model_provenance.py`
  - `apps/api/tests/unit/exam_optimizer/`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/workbench/src/panels/examPlanner/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/exam_compare tests/integration/exam_planning tests/integration/test_migrations.py tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** closed 2026-11-23. Adds the grade-model provenance
  columns and migration `0053_exam_plan_grade_model_provenance` (schema 50 → 51),
  flattens `source`/`label`/`artifact_hash` into the selection disclosure, adds
  the comparison-section opt-in checkbox, replaces the stale real-fitting
  refusal copy, and moves `FSRS_EXAM_OPTIMIZER_REF` to `c6ada86`
  (loader/selection at `820a4e3`). Evidence: the slice record.

### WS-2026-11-23-personalized-grade-model

- **Slice:** App-side personalized grade-model opt-in (ADR 0188)
- **Owner:** fsrs-cards-personalized-grade-model
- **Status:** closed
- **Integrator:** fsrs-cards-personalized-grade-model
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/src/fsrs_cards_api/modules/exam_compare/`
  - `apps/api/tests/unit/exam_optimizer/`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/api/tests/integration/exam_compare/`
  - `apps/workbench/src/panels/examPlanner/`
  - `apps/workbench/tests/`
  - `packages/api-client/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/exam_compare tests/integration/exam_planning tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** closed 2026-11-23. New request/response fields only; no schema
  or migration. Optimizer pin moved to `8fa55f4`, and the GitHub repository variable
  `FSRS_EXAM_OPTIMIZER_REF` was set to `8fa55f462f08a960812e68a4bc5f93337268c832`.
  Gates: `ci:backend` 1318 passed / 7 skipped; `ci:frontend` pass; client 55; workbench
  typecheck/build and full Vitest 1203; targeted planner/comparison Playwright; docs,
  ownership, and help-coverage gates. Evidence: the slice record.

### WS-2026-11-23-optional-optimizer

- **Slice:** Optional optimizer improvements — per-date caps, strategy plan, opt-in rollover,
  calibration export (ADRs 0185–0187)
- **Owner:** fsrs-cards-optional-optimizer
- **Status:** closed
- **Integrator:** fsrs-cards-optional-optimizer
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/src/fsrs_cards_api/modules/exam_compare/`
  - `apps/api/scripts/calibrate_exam_model.py`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/api/tests/integration/exam_compare/`
  - `apps/api/tests/integration/exam_optimizer/`
  - `apps/api/tests/unit/exam_optimizer/`
  - `apps/workbench/src/panels/examPlanner/`
  - `apps/workbench/src/panels/review/ReviewPanel.tsx`
  - `apps/workbench/src/panels/settings/`
  - `apps/workbench/src/shell/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `packages/api-client/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/exam_planning tests/integration/exam_compare tests/integration/exam_optimizer tests/unit/exam_optimizer tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm workbench:typecheck && pnpm workbench:test`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - targeted Playwright specs for the planner, study mode, comparison, and auto-rollover
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** closed 2026-11-23. P1–P4 delivered: per-date caps, strategy-backed plans (ADR 0185), opt-in rollover (ADR 0186), and the calibration observations export plus optimizer handoff (ADR 0187). Gates: backend 1310 passed / 7 skipped; frontend gate; 8 targeted Playwright specs; client 55; docs/help/ownership gates. Optimizer pin unchanged at 7373c40. Evidence: the four slice records and the handoff note.

### WS-2026-11-23-optimizer-integrator

- **Slice:** Exam optimizer parallel integration — Phase 0 contracts and shared files
- **Owner:** fsrs-cards-integrator
- **Status:** closed
- **Integrator:** fsrs-cards-integrator
- **Owned paths (write):**
  - `docs/contracts/openapi.v1.json`
  - `packages/api-client/src/generated/schema.d.ts`
  - `packages/api-client/src/client.ts`
  - `apps/api/src/fsrs_cards_api/app_factory.py`
  - `apps/api/src/fsrs_cards_api/composition.py`
  - `docs/tasks/ownership.md`
  - `docs/tasks/slice-roadmap.md`
  - `docs/tasks/delivered-log.md`
  - `docs/README.md`
  - `docs/decisions/README.md`
  - `docs/archive/exam-optimizer-parallel-plan.md`
  - `apps/api/tests/architecture/`
- **Shared files needed (no write):** none
- **Scoped verification:**
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm docs:generate && pnpm docs:check`
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
- **Integration request:** closed 2026-11-23. Integrated A–D in order, regenerated the
  contract and client, registered the comparison router, applied the pane section, updated
  the docs indexes and roadmap, and ran the full gates: `ci:backend` 1296 passed / 7 skipped
  and `ci:frontend` pass. The optimizer pin move to `7373c40` follows as a separate commit.

### WS-2026-11-23-optimizer-cadence

- **Slice:** Optimizer cadence, day rollover, and session budget (ADR 0181)
- **Owner:** fsrs-cards-optimizer-cadence
- **Status:** closed
- **Integrator:** fsrs-cards-integrator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/sessions/service.py`
  - `apps/api/src/fsrs_cards_api/modules/sessions/schemas.py`
  - `apps/api/src/fsrs_cards_api/modules/sessions/api.py`
  - `apps/api/src/fsrs_cards_api/modules/reviews/service.py`
  - `apps/workbench/src/shell/sidebar/StudyModeHeader.tsx`
  - `apps/workbench/src/shell/studyModePlan.ts`
  - `apps/workbench/src/shell/sidebar/SessionBudget.tsx`
  - `apps/api/tests/integration/sessions/test_optimizer_sessions.py`
  - `apps/api/tests/integration/sessions/test_optimizer_rollover.py`
  - `apps/workbench/tests/studyModePlan.test.ts`
  - `apps/workbench/e2e/study-mode.spec.ts`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-integrator
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-integrator
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-integrator
  - `apps/workbench/src/panels/examPlanner/ExamPlannerPanel.tsx` — integrator: fsrs-cards-integrator
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-integrator
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-integrator
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-integrator
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/sessions tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/studyModePlan.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/study-mode.spec.ts`
- **Integration request:** one typed `optimizer_budget` field on `SessionSummaryOut`, no new
  route; the shell performs one rolling replan and one rollover attempt on start.

### WS-2026-11-23-optimizer-controls

- **Slice:** Planner scenario controls and the time-cap boundary (ADR 0182)
- **Owner:** fsrs-cards-optimizer-controls
- **Status:** closed
- **Integrator:** fsrs-cards-integrator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/schemas.py`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/models.py`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/api.py`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/service.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/scenario.py`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/workbench/src/panels/examPlanner/examPlannerModel.ts`
  - `apps/workbench/src/panels/examPlanner/ExamPlannerPanel.tsx`
  - `apps/workbench/src/panels/examPlanner/ExamPlannerPanel.module.css`
  - `apps/workbench/tests/examPlannerModel.test.ts`
  - `apps/workbench/e2e/exam-planner.spec.ts`
  - `docs/help/exam-planner.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-integrator
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-integrator
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-integrator
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-integrator
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-integrator
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-integrator
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/exam_planning tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/examPlannerModel.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/exam-planner.spec.ts`
- **Integration request:** request-field additions only; review-time caps stay hidden per
  optimizer ADR-0015/0034; no schema or migration; the contract regenerates in the integration
  window.

### WS-2026-11-23-optimizer-compare

- **Slice:** Four-policy comparison surface (ADR 0183)
- **Owner:** fsrs-cards-optimizer-compare
- **Status:** closed
- **Integrator:** fsrs-cards-integrator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/exam_compare/`
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/comparison.py`
  - `apps/api/tests/integration/exam_compare/`
  - `apps/workbench/src/panels/examPlanner/PolicyComparisonSection.tsx`
  - `apps/workbench/src/panels/examPlanner/PolicyComparisonSection.module.css`
  - `apps/workbench/tests/policyComparison.test.ts`
  - `apps/workbench/e2e/exam-compare.spec.ts`
- **Shared files needed (no write):**
  - `apps/api/src/fsrs_cards_api/app_factory.py` — integrator: fsrs-cards-integrator
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-integrator
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-integrator
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-integrator
  - `apps/workbench/src/panels/examPlanner/ExamPlannerPanel.tsx` — integrator: fsrs-cards-integrator
  - `docs/help/exam-planner.md` — integrator: fsrs-cards-integrator
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-integrator
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-integrator
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-integrator
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/exam_compare tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/policyComparison.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/exam-compare.spec.ts`
- **Integration request:** register the new router in `app_factory.py` and add the one-line
  section import to the planner pane; the route is read-only and never persists.

### WS-2026-11-23-optimizer-calibration

- **Slice:** Read-only calibration readiness report (ADR 0184)
- **Owner:** fsrs-cards-optimizer-calibration
- **Status:** closed
- **Integrator:** fsrs-cards-integrator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/observations.py`
  - `apps/api/scripts/calibrate_exam_model.py`
  - `apps/api/tests/integration/exam_optimizer/`
  - `apps/api/tests/unit/exam_optimizer/`
- **Shared files needed (no write):** none
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/exam_optimizer tests/unit -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
- **Integration request:** read-only observation builder and script; no API, schema, or
  shared-file change at the time. Superseded by ADR 0188/0190: personalized fitting is now
  opt-in and sample-gated.

### WS-2026-11-23-reset-sequences

- **Slice:** Reset-safe review sequences (F-01, ADR 0180)
- **Owner:** fsrs-cards-reset-sequences
- **Status:** closed
- **Integrator:** fsrs-cards-reset-sequences
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/reviews/`
  - `apps/api/src/fsrs_cards_api/modules/sessions/`
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/`
  - `apps/api/src/fsrs_cards_api/infrastructure/reviews/`
  - `apps/api/src/fsrs_cards_api/infrastructure/sessions/`
  - `apps/api/src/fsrs_cards_api/composition.py`
  - `apps/api/tests/integration/sessions/`
  - `docs/decisions/0180-reset-safe-review-sequences.md`
  - `docs/tasks/slices/2026-11-23-reset-safe-review-sequences.md`
  - `docs/architecture/scheduling.md`
  - `docs/architecture/domain-model.md`
  - `docs/architecture/database.md`
  - `docs/tasks/slice-roadmap.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-reset-sequences
  - `docs/decisions/README.md` — integrator: fsrs-cards-reset-sequences
  - `docs/README.md` — integrator: fsrs-cards-reset-sequences
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-reset-sequences
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/sessions tests/integration/content tests/integration/statistics tests/integration/transfer tests/integration/fsrs_store tests/unit/reviews tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm ci:backend`
  - `pnpm docs:check`
- **Integration request:** closed 2026-11-23. Full backend gate 1265 passed / 7 skipped;
  docs, ownership, and help-coverage gates pass. No schema, API, or frontend change.
  Evidence: [the slice record](../tasks/slices/2026-11-23-reset-safe-review-sequences.md).

### WS-2026-11-23-sibling-pin-0-4-1

- **Slice:** Sibling pin reconciliation — optimizer SLICE-14 and `fsrs-full` 0.4.1
- **Owner:** fsrs-cards-pin-0-4-1
- **Status:** closed
- **Integrator:** fsrs-cards-pin-0-4-1
- **Owned paths (write):**
  - `docs/SDLC-GOVERNANCE.md`
  - `docs/tasks/slice-roadmap.md`
  - `docs/tasks/slices/2026-11-23-sibling-pin-0-4-1.md`
  - `apps/api/pyproject.toml`
  - `apps/api/uv.lock`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-pin-0-4-1
  - `docs/README.md` — integrator: fsrs-cards-pin-0-4-1
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-pin-0-4-1
- **Scoped verification:**
  - `cd apps/api && uv lock --check`
  - `pnpm ci:backend`
  - `pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py tests/architecture/test_help_coverage.py -q`
- **Integration request:** closed 2026-11-23. Single-session self-integration; GitHub
  variables `FSRS_FULL_REF` and `FSRS_EXAM_OPTIMIZER_REF` updated to the audited commits.
  Evidence: [the slice record](../tasks/slices/2026-11-23-sibling-pin-0-4-1.md).

### WS-2026-11-23-optimizer-session

- **Slice:** Explicit optimizer session and all-attempt budget (Option 2, ADR 0179)
- **Owner:** fsrs-cards-28
- **Status:** closed
- **Integrator:** fsrs-cards-28
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/sessions/`
  - `apps/api/src/fsrs_cards_api/modules/reviews/service.py`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/src/fsrs_cards_api/infrastructure/sessions/`
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/repositories.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py`
  - `apps/api/src/fsrs_cards_api/shared/errors.py`
  - `apps/api/src/fsrs_cards_api/composition.py`
  - `apps/api/migrations/versions/0052_optimizer_session_mode.py`
  - `apps/api/tests/`
  - `apps/workbench/src/shell/sidebar/StudyModeHeader.tsx`
  - `apps/workbench/src/shell/studyModePlan.ts`
  - `apps/workbench/e2e/`
  - `packages/api-client/`
  - `docs/`
  - `CLAUDE.md`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
  - Alembic upgrade/downgrade round-trip
- **Integration request:** closed 2026-11-23; see the slice record for evidence.

### WS-2026-11-23-advisory-mode

- **Slice:** Advisory exam-plan mode (ADR 0178)
- **Owner:** fsrs-cards-28
- **Status:** closed
- **Integrator:** fsrs-cards-28
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/api/tests/unit/exam_planning/`
  - `apps/workbench/src/panels/examPlanner/`
  - `packages/api-client/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
- **Integration request:** closed 2026-11-23; see the slice record.

### WS-2026-11-23-plan-staleness

- **Slice:** Advisory plan staleness (ADR 0177)
- **Owner:** fsrs-cards-28
- **Status:** closed
- **Integrator:** fsrs-cards-28
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/workbench/src/panels/examPlanner/`
  - `packages/api-client/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
- **Integration request:** closed 2026-11-23; see the slice record.

### WS-2026-11-23-rolling-replan

- **Slice:** Manual rolling replan from real reviews (ADR 0176)
- **Owner:** fsrs-cards-28
- **Status:** closed
- **Integrator:** fsrs-cards-28
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/rolling.py`
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/tests/integration/exam_planning/`
  - `apps/workbench/src/panels/examPlanner/`
  - `packages/api-client/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
- **Integration request:** closed 2026-11-23; see the slice record.

### WS-2026-11-23-advisory-exam-plan-store

- **Slice:** Advisory exam plan store, API, and pane (ADR 0175)
- **Owner:** fsrs-cards-28
- **Status:** closed
- **Integrator:** fsrs-cards-28
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/exam_planning/`
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_planning/`
  - `apps/api/migrations/versions/0051_exam_plans.py`
  - `apps/workbench/src/panels/examPlanner/`
  - `docs/`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
- **Integration request:** closed 2026-11-23; see the slice record for evidence.

### WS-2026-11-23-exam-optimizer-adapter

- **Slice:** Read-only fsrs-exam-optimizer adapter (ADR 0174)
- **Owner:** fsrs-cards-28
- **Status:** closed
- **Integrator:** fsrs-cards-28
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/tests/integration/exam_optimizer/`
  - `apps/api/tests/architecture/test_import_boundaries.py`
  - `apps/api/pyproject.toml`
  - `apps/api/uv.lock`
  - `apps/desktop/backend/fsrs_cards_api.spec`
  - `scripts/build_desktop_backend.py`
  - `scripts/prepare_deploy_context.py`
  - `deploy/Dockerfile`
  - `deploy/README.md`
  - `.github/actions/`
  - `.github/workflows/`
  - `docs/`
  - `CLAUDE.md`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
- **Integration request:** closed 2026-11-23. Gate 2 tests pass; CI variables and pins
  recorded in SDLC governance §9.2.
