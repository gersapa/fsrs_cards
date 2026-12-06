---
title: "Closed Workstreams — December 2026"
summary: "Closed workstream records from 2026-12-01 through 2026-12-04."
status: "Archived"
date: "2026-12-04"
---

# Closed Workstreams — December 2026

- **Status:** Archived; historical workstream records, read-only.
- **Date:** 2026-12-04
- **Archived:** 2026-12-05

Moved out of [Workstream Ownership](../tasks/ownership.md) on 2026-12-05. Read
only when tracing an earlier workstream.

### WS-2026-12-04-revision-simulator-follow-up-depth

- **Slice:** Revision Simulator follow-up scoring depth (ADR 0237)
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/src/fsrs_cards_api/modules/revision_simulator/`
  - `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`
  - `apps/workbench/src/panels/revisionSimulator/`
  - `apps/workbench/tests/revisionSimulatorModel.test.ts`
  - `docs/{help/revision-simulator.md,architecture/workbench.md,decisions/0237-*.md,tasks/slices/2026-12-04-revision-simulator-follow-up-depth.md}`
- **Shared files (integrator):** `docs/tasks/{slice-roadmap,ownership}.md` and the
  generated `docs/README.md`, `docs/decisions/README.md`, and
  `docs/tasks/delivered-log.md` — integrator: fsrs-cards-revision-simulator.
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator -q`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/revisionSimulatorModel.test.ts`
  - `pnpm workbench:typecheck`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`
- **Integration request:** none; one optional scenario key with a 0 default. No sibling
  library, schema, migration, OpenAPI, or generated-client change.

### WS-2026-12-03-review-copy-card

- **Slice:** Copy the whole Review card
- **Owner:** fsrs-cards-review-copy
- **Status:** closed
- **Integrator:** fsrs-cards-review-copy
- **Owned paths (write):**
  - `apps/workbench/src/panels/review/`
  - `apps/workbench/src/panels/settings/keyboardShortcuts.ts`
  - `apps/workbench/tests/{reviewCopy,reviewShortcuts,keyboardShortcuts}.test.ts`
  - `apps/workbench/e2e/review-action-bar.spec.ts`
  - `docs/help/{review,keyboard-shortcuts}.md`
- **Shared files (integrator):** `docs/tasks/{slice-roadmap,delivered-log,ownership}.md`
  and the generated `docs/README.md` — integrator: fsrs-cards-review-copy.
- **Scoped verification:**
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/reviewCopy.test.ts tests/reviewShortcuts.test.ts tests/keyboardShortcuts.test.ts`
  - `pnpm workbench:build`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/review-action-bar.spec.ts`
- **Integration request:** none; clipboard and presentation behavior only. No sibling
  library, schema, migration, API, or scheduler change.

### WS-2026-12-02-shared-study-before-revision

- **Slice:** Shared Study before revision starts option
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`
  - `apps/workbench/src/panels/revisionSimulator/`
  - `apps/workbench/tests/revisionSimulatorModel.test.ts`
  - `apps/workbench/e2e/revision-simulator.spec.ts`
  - `docs/{help/revision-simulator.md,decisions/0233-*.md,tasks/{slice-roadmap,ownership}.md}`
- **Shared files (integrator):** none; request and result payloads stay untyped, so the
  OpenAPI snapshot and generated client do not change.
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm --filter @fsrs-cards/workbench typecheck && pnpm --filter @fsrs-cards/workbench exec vitest run tests/revisionSimulatorModel.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/revision-simulator.spec.ts`
- **Integration request:** none; one shared top-level `pre_revision` replaces the
  direction-specific paths. No sibling library, schema, migration, or saved-default schema
  change.

### WS-2026-12-02-forward-planning-regular-study

- **Slice:** Forward Planning assumes regular study before revision
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`
  - `apps/workbench/src/panels/revisionSimulator/`
  - `apps/workbench/tests/revisionSimulatorModel.test.ts`
  - `docs/{help/revision-simulator.md,decisions/0232-*.md,tasks/{slice-roadmap,ownership}.md}`
- **Shared files (integrator):** none; the request and result payloads stay untyped, so
  the OpenAPI snapshot and generated client do not change.
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm --filter @fsrs-cards/workbench typecheck && pnpm --filter @fsrs-cards/workbench exec vitest run tests/revisionSimulatorModel.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/revision-simulator.spec.ts`
- **Integration request:** none; the projection reuses the sibling library's
  `planner_at_revision_start(..., pre_revision="regular_fsrs")`. No library, schema,
  migration, or saved-default change.

### WS-2026-12-02-revision-simulator-auto-tier-c-protection

- **Slice:** Revision Simulator automatic Tier C protection
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`
  - `apps/workbench/src/panels/revisionSimulator/`
  - `apps/workbench/tests/revisionSimulatorModel.test.ts`
  - `docs/{help/revision-simulator.md,decisions/0227-*.md,tasks/{slice-roadmap,ownership}.md}`
- **Shared files (integrator):** none; the request and defaults payloads stay untyped, so
  the OpenAPI snapshot and generated client do not change.
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm --filter @fsrs-cards/workbench typecheck && pnpm --filter @fsrs-cards/workbench exec vitest run tests/revisionSimulatorModel.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/revision-simulator.spec.ts`
- **Integration request:** none; ADR 0227 records the adapter placement and the opt-in
  library path. No sibling library, schema, migration, or saved-default schema change.

### WS-2026-12-01-revision-simulator-planner-013-alignment

- **Slice:** Revision Simulator planner 0.1.3 alignment
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`
  - `apps/workbench/src/panels/revisionSimulator/`
  - `apps/workbench/tests/revisionSimulatorModel.test.ts`
  - `docs/{help/revision-simulator.md,tasks/{slice-roadmap,ownership}.md}`
- **Shared files (integrator):** none; the request and defaults payloads stay untyped, so
  the OpenAPI snapshot and generated client do not change.
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm --filter @fsrs-cards/workbench typecheck && pnpm --filter @fsrs-cards/workbench exec vitest run tests/revisionSimulatorModel.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/revision-simulator.spec.ts`
- **Integration request:** none; requires the sibling `revision-planner` working tree with
  `Options.protect_c`, `Options.maximize_new_starts`, `date_overrides`, and optional
  `a_floor`.

### WS-2026-12-01-revision-simulator-testable-reassessment

- **Slice:** Revision Simulator Tier C reassessment
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  - `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`
  - `apps/workbench/src/panels/revisionSimulator/`
  - `apps/workbench/tests/revisionSimulatorModel.test.ts`
  - `docs/{help/revision-simulator.md,tasks/{slice-roadmap,ownership}.md}`
- **Shared files (integrator):** none; the request and defaults payloads stay untyped, so
  the OpenAPI snapshot and generated client do not change.
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm --filter @fsrs-cards/workbench typecheck && pnpm --filter @fsrs-cards/workbench exec vitest run tests/revisionSimulatorModel.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/revision-simulator.spec.ts`
- **Integration request:** none; requires the sibling `revision-planner` working tree with
  `Options.reassess_testable_relearning`.

### WS-2026-12-01-revision-simulator-saved-defaults

- **Slice:** Revision Simulator saved defaults (ADR 0226)
- **Owner:** fsrs-cards-revision-simulator
- **Status:** closed
- **Integrator:** fsrs-cards-revision-simulator
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/{infrastructure/exam_optimizer,modules/revision_simulator}/`
  - `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`
  - `apps/workbench/src/panels/revisionSimulator/`
  - `apps/workbench/tests/revisionSimulatorModel.test.ts`, `apps/workbench/e2e/revision-simulator.spec.ts`
  - `docs/{help/revision-simulator.md,decisions/0226-*.md,tasks/{slice-roadmap,ownership}.md}`
- **Shared files (integrator):**
  - `apps/api/src/fsrs_cards_api/infrastructure/{content/{models,repositories},database/schema}.py`
  - `apps/api/migrations/versions/0066_revision_simulator_defaults.py`
  - `apps/api/src/fsrs_cards_api/modules/import_export/{archive,archive_export,archive_import}.py`
  - `apps/api/tests/integration/{test_migrations,test_migration_0066}.py`
  - `packages/api-client/src/client.ts`, `docs/contracts/openapi.v1.json`
  - `docs/architecture/{database,overview}.md`
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator tests/integration/test_migrations.py tests/integration/test_migration_0066.py tests/architecture -q`
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm --filter @fsrs-cards/workbench typecheck && pnpm --filter @fsrs-cards/workbench exec vitest run tests/revisionSimulatorModel.test.ts`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/revision-simulator.spec.ts`
- **Integration request:** none; migration head `0066` is the serial ordering point.
