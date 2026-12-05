---
title: "Workstream Ownership"
summary: "This document is the mechanism behind SDLC governance §15. A slice is the unit of delivery. A workstream is one session working one slice with declared owned…"
status: "Active"
date: "2026-11-13"
---

# Workstream Ownership

- **Status:** Active ownership register and concurrency rules; adopted 2026-11-13
  ([ADR 0138](../decisions/0138-workstream-parallel-delivery.md)).
- **Date:** 2026-11-13

This document is the mechanism behind [SDLC governance §15](../SDLC-GOVERNANCE.md). A slice is
the unit of delivery. A workstream is one session working one slice with declared owned paths.
The register is authoritative: if a path is not owned by an active workstream, it has no
concurrent writer.

## Rules

- One active workstream per session, and one bounded slice per workstream.
- Owned paths are repository-relative prefixes or globs. No two active workstreams may have
  overlapping write paths.
- Reading is unrestricted. Writing outside the declared owned paths is a policy violation.
- Shared files are never owned by a feature workstream; the integrator is their only writer.
- Every workstream names an integrator, even if it never needs one, so escalation is
  unambiguous.
- A workstream that needs a shared file submits an integration request; it does not edit the
  file.
- A workstream that needs a path owned by another workstream requests the change and continues
  on its own paths. It does not edit the other workstream’s files.
- Closed workstreams move to §Closed and their active claims are removed.

## Declaration format

Add one record per concurrent workstream before it starts. Keep the field names exact; the
ownership test parses them. Every record names a default integrator; a shared-file line may
name a different integrator for that file.

```markdown
### WS-YYYY-MM-DD-<slug>

- **Slice:** <name and ADR>
- **Owner:** <session identifier>
- **Status:** active | integrated | closed
- **Integrator:** <name>
- **Owned paths (write):**
  - `path/prefix/`
  - `path/to/file.ts`
- **Shared files needed (no write):**
  - `package.json` — integrator: <name>
- **Scoped verification:**
  - `command`
- **Integration request:** <commit range, changed files, evidence, docs/migration impact>
```

## Active workstreams

None.


## Shared files and the integrator

| Area | Shared files |
|---|---|
| Root | `package.json`, `pnpm-lock.yaml`, `CLAUDE.md`, `README.md` |
| Process | `docs/SDLC-GOVERNANCE.md`, `docs/tasks/ownership.md`, `docs/tasks/slice-roadmap.md`, `docs/tasks/delivered-log.md` |
| Generated documentation | `docs/README.md`, `docs/decisions/README.md`, `docs/tasks/slices/**` |
| Verification | `docs/testing.md`, `apps/api/tests/architecture/**` |
| Workbench central | `src/shell/types.ts`, `src/shell/panelTypes.ts`, `src/shell/panelRegistry.ts`, `src/shell/Workbench.tsx`, `src/shell/ContextualSidebar.tsx`, `src/app/App.tsx`, `src/app/services.ts`, `src/platform/browser.ts`, `vite.config.ts`, `playwright.config.ts` |
| Backend central | `composition.py`, `app_factory.py`, `infrastructure/database/schema.py`, `migrations/env.py`, `alembic.ini` |
| Contract | `docs/contracts/openapi.v1.json`, `packages/api-client/src/generated/schema.d.ts`, `packages/api-client/src/client.ts` |
| CI | `.github/workflows/*.yml` |
| Migrations | Each new revision file is owned by its workstream, but the migration head is a serial ordering point: create revisions one at a time |

### Integrator role and cadence

- One named integrator per shared file at a time. The integrator is the only writer.
- A workstream submits an integration request with its commit range, changed files, evidence,
  and documentation or migration impact. The integrator applies the change, runs the
  shared-file checks, and records the integration.
- Cadence: at each slice boundary, plus fixed slots (for example midday and end of day) when
  more than one workstream is active. A workstream that needs a shared edit pauses that part
  of its work and continues on owned paths.
- During a merge window, the integrator is also the only writer of generated documentation and
  the roadmap.

## Scoped verification matrix

Run the row for the paths a workstream touched. The full baseline is an integration and
release gate, not a per-session requirement.

| Changed paths | Required before integration |
|---|---|
| `docs/**` (non-generated) | `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`; `pnpm docs:check` |
| `docs/decisions/**` | The documentation test, plus the ADR index row |
| `apps/api/migrations/**` or `infrastructure/database/schema.py` | `uv run pytest tests/architecture/test_migration_heads.py tests/integration/test_migrations.py -q`; disposable Alembic round-trip; `uv run mypy src` |
| `apps/api/src/fsrs_cards_api/modules/content/**` | `uv run pytest tests/integration/content tests/unit/content -q`; `uv run ruff check .`; `uv run mypy src` |
| `apps/api/src/fsrs_cards_api/infrastructure/content/**` | `uv run pytest tests/integration/content -q`; ruff; mypy |
| `apps/api/src/fsrs_cards_api/modules/retrieval/**` or `infrastructure/retrieval/**` | `uv run pytest tests/unit/retrieval tests/integration/retrieval -q`; `uv run ruff check .`; `uv run mypy src` |
| `apps/api/scripts/**` | `uv run ruff check .`; run the script directly when it has a safe invocation |
| `apps/workbench/src/panels/**` | `pnpm workbench:typecheck`; targeted Vitest files; `pnpm workbench:build` |
| Central workbench shell files | `pnpm workbench:typecheck`; `tests/registry.test.ts` and `tests/panelImports.test.ts`; `pnpm workbench:build` |
| `apps/workbench/e2e/**` | Targeted `playwright test <files>`; the full E2E suite at integration |
| OpenAPI contract or generated client | `pnpm openapi:export`; `pnpm client:generate`; `pnpm client:typecheck`; `pnpm client:test`; `git diff --exit-code` on generated files |
| `package.json` or the lockfile | `pnpm install --frozen-lockfile`; `pnpm ci:frontend` |
| `.github/workflows/**` | Review plus the first CI run; not fully verifiable locally |

`pnpm ci:backend`, `pnpm ci:frontend`, `pnpm ci:postgres`, both E2E suites, and the full
release sequence remain the integration baseline.

## Closed workstreams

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
  - `docs/tasks/exam-optimizer-parallel-plan.md`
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
  Evidence: [the slice record](slices/2026-11-23-reset-safe-review-sequences.md).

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
  Evidence: [the slice record](slices/2026-11-23-sibling-pin-0-4-1.md).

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

### WS-2026-11-22-retire-exam-revision

- **Slice:** Retire exam_revision and the old exam planner (ADR 0172)
- **Owner:** fsrs-cards-28
- **Status:** closed
- **Integrator:** fsrs-cards-28
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/`
  - `apps/api/tests/`
  - `apps/api/migrations/`
  - `apps/api/pyproject.toml`
  - `apps/api/uv.lock`
  - `apps/workbench/src/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `packages/api-client/`
  - `apps/desktop/backend/fsrs_cards_api.spec`
  - `scripts/`
  - `deploy/Dockerfile`
  - `deploy/README.md`
  - `.github/actions/`
  - `.github/workflows/`
  - `docs/` except generated index regions and slice records
  - `CLAUDE.md`
  - `README.md`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
  - `uv run pytest tests/architecture/test_documentation.py tests/architecture/test_help_coverage.py -q`
- **Integration request:** closed 2026-11-22. Backend 1243 passed / 7 skipped; frontend
  gate green; migration round-trip and desktop smoke at schema 48; see
  `docs/tasks/slices/2026-11-22-retire-exam-revision.md`.

### WS-2026-11-22-rsd-retention

- **Slice:** RSD: retention at a specific date (ADR 0170)
- **Owner:** Claude Code (rsd-retention)
- **Status:** closed
- **Integrator:** Claude Code (rsd-retention)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/content/`
  - `apps/api/src/fsrs_cards_api/infrastructure/content/`
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/repositories.py`
  - `apps/api/src/fsrs_cards_api/modules/sessions/`
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/tests/unit/content/`
  - `apps/api/tests/unit/sessions/`
  - `apps/api/tests/integration/content/`
  - `apps/api/tests/integration/sessions/`
  - `apps/api/tests/integration/transfer/`
  - `apps/workbench/src/shell/rsd.ts`
  - `apps/workbench/src/shell/savedSearches.ts`
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/panels/transfer/export/`
  - `apps/workbench/src/panels/transfer/ExportScreen.tsx`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/browse-element-filter.spec.ts`
  - `packages/api-client/src/client.ts`
  - `packages/api-client/tests/client.test.ts`
  - `docs/architecture/workbench.md`
  - `docs/architecture/scheduling.md`
  - `docs/help/browse.md`
  - `docs/help/transfer.md`
  - `docs/tasks/slices/2026-11-21-rsd-retention-at-specific-date.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: Claude Code (rsd-retention)
  - `packages/api-client/src/generated/schema.d.ts` — integrator: Claude Code (rsd-retention)
  - `docs/tasks/ownership.md` — integrator: Claude Code (rsd-retention)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (rsd-retention)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (rsd-retention)
  - `docs/README.md` — integrator: Claude Code (rsd-retention)
- **Scoped verification:**
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `cd apps/api && uv run pytest tests/unit/content tests/integration/content tests/unit/sessions tests/integration/sessions tests/integration/transfer tests/architecture tests/test_openapi_snapshot.py -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/browse-element-filter.spec.ts e2e/browse-interaction.spec.ts e2e/transfer.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** Delivered 2026-11-22; evidence in
  `docs/tasks/slices/2026-11-21-rsd-retention-at-specific-date.md`. Single-session slice;
  the integrator is the same session, so the shared contract, client, and process files
  were edited directly. No schema or migration change.

### WS-2026-11-20-profile-sort-order

- **Slice:** Profile list sort order (UI refinement)
- **Owner:** Claude Code (profile-sort-order)
- **Status:** closed
- **Integrator:** Claude Code (profile-sort-order)
- **Owned paths (write):**
  - `apps/workbench/src/shell/profile/profileModel.ts`
  - `apps/workbench/tests/profileModel.test.ts`
  - `docs/tasks/slices/2026-11-20-profile-sort-order.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (profile-sort-order)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (profile-sort-order)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (profile-sort-order)
  - `docs/README.md` — integrator: Claude Code (profile-sort-order)
- **Scoped verification:**
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`
  - `pnpm workbench:typecheck`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-20; evidence in
  `docs/tasks/slices/2026-11-20-profile-sort-order.md`. `ci:frontend` passed (54 client,
  1,075 workbench, typechecks, build); ownership test 5 passed; `docs:check` current. The
  architecture documentation suite has one unrelated failure: `docs/help/review.md`'s
  summary exceeds 200 characters, owned by the concurrent help-topic workstream.

### WS-2026-11-20-profile-modal-dialogs

- **Slice:** Profile action modal dialogs (UI refinement)
- **Owner:** Claude Code (profile-modal-dialogs)
- **Status:** closed
- **Integrator:** Claude Code (profile-modal-dialogs)
- **Owned paths (write):**
  - `apps/workbench/src/shell/profile/`
  - `apps/workbench/src/panels/settings/ProfileSettingsSection.tsx`
  - `apps/workbench/src/styles/tokens.css`
  - `apps/workbench/tests/profileModel.test.ts`
  - `docs/help/profiles.md`
  - `docs/architecture/workbench.md`
  - `docs/tasks/slices/2026-11-20-profile-modal-dialogs.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (profile-modal-dialogs)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (profile-modal-dialogs)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (profile-modal-dialogs)
  - `docs/testing.md` — integrator: Claude Code (profile-modal-dialogs)
  - `docs/README.md` — integrator: Claude Code (profile-modal-dialogs)
- **Scoped verification:**
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`
  - `pnpm workbench:test`
  - `pnpm workbench:build`
  - `pnpm ci:frontend`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-20; evidence in
  `docs/tasks/slices/2026-11-20-profile-modal-dialogs.md`. `ci:frontend` passed
  (54 client, 1,074 workbench, typechecks, build); docs/ownership tests passed. Packaged
  manual drill not run.

### WS-2026-11-20-semantic-index-maintenance

- **Slice:** Semantic index auto-maintenance (ADR 0161)
- **Owner:** fsrs-cards-7d
- **Status:** closed
- **Integrator:** fsrs-cards-7d
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/retrieval/`
  - `apps/api/src/fsrs_cards_api/infrastructure/retrieval/`
  - `apps/api/tests/unit/retrieval/`
  - `apps/api/tests/integration/retrieval/`
  - `apps/workbench/src/shell/semanticIndexPolicy.ts`
  - `apps/workbench/src/shell/semanticIndexer.ts`
  - `apps/workbench/src/shell/semanticIndexIntent.ts`
  - `apps/workbench/src/shell/SemanticIndexProvider.tsx`
  - `apps/workbench/src/shell/StatusBar.tsx`
  - `apps/workbench/src/shell/StatusBar.module.css`
  - `apps/workbench/src/shell/events.ts`
  - `apps/workbench/src/shell/searchPreferences.ts`
  - `apps/workbench/src/panels/settings/BrowserSearchSettingsSection.tsx`
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/panels/quickSearch/`
  - `apps/workbench/src/panels/related/`
  - `apps/workbench/src/panels/transfer/import/ImportResult.tsx`
  - `apps/workbench/tests/semanticIndexPolicy.test.ts`
  - `apps/workbench/tests/semanticIndexer.test.ts`
  - `apps/workbench/tests/semanticIndexIntent.test.ts`
  - `apps/workbench/tests/searchPreferences.test.ts`
  - `apps/workbench/tests/quickSearch.test.ts`
  - `apps/workbench/tests/browseMenuModel.test.ts`
  - `apps/workbench/e2e/semantic-index.spec.ts`
  - `apps/workbench/e2e/browse-semantic.spec.ts`
  - `apps/workbench/e2e/quick-search.spec.ts`
  - `docs/decisions/0161-client-driven-semantic-index-maintenance.md`
  - `docs/tasks/slices/2026-11-20-semantic-index-maintenance.md`
  - `docs/architecture/assistant.md`
  - `docs/architecture/workbench.md`
  - `docs/help/browse.md`
  - `docs/help/assistant.md`
- **Shared files needed (no write):**
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-7d
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-7d
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-7d
  - `apps/api/src/fsrs_cards_api/shared/errors.py` — integrator: fsrs-cards-7d
  - `apps/workbench/src/app/App.tsx` — integrator: fsrs-cards-7d
  - `apps/workbench/src/shell/Workbench.tsx` — integrator: fsrs-cards-7d
  - `docs/testing.md` — integrator: fsrs-cards-7d
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-7d
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-7d
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-7d
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/retrieval tests/integration/retrieval -q`
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `pnpm openapi:export`
  - `pnpm client:generate`
  - `pnpm client:typecheck`
  - `pnpm client:test`
  - `pnpm workbench:typecheck`
  - `pnpm workbench:test`
  - `pnpm workbench:build`
  - `pnpm docs:generate`
  - `pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
- **Integration request:** Single-session slice; the integrator above is the same session, so shared contract, shell, and process files are edited directly. The uncommitted Browse sidebar work must land before Browser integration; backend and shell-controller phases can proceed now. No schema or migration impact.

### WS-2026-11-20-delimited-transfer-grammar

- **Slice:** Tab/Pipe field separators and quoted comma tag lists (ADR 0160)
- **Owner:** fsrs-cards-delimited-transfer
- **Status:** closed
- **Integrator:** fsrs-cards-delimited-transfer
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/tests/unit/import_export/`
  - `apps/api/tests/integration/transfer/`
  - `apps/api/tests/integration/sessions/test_import_review.py`
  - `apps/workbench/src/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `packages/api-client/src/client.ts`
  - `packages/api-client/tests/client.test.ts`
  - `docs/help/transfer.md`
  - `docs/architecture/`
  - `docs/product/PROJECT_BRIEF.md`
  - `docs/testing.md`
  - `docs/decisions/0160-delimited-transfer-grammar.md`
  - `docs/tasks/slices/2026-11-20-delimited-transfer-grammar.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/README.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/decisions/README.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-delimited-transfer
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-delimited-transfer
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/import_export tests/integration/transfer tests/integration/sessions tests/test_openapi_snapshot.py -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `cd apps/workbench && pnpm exec playwright test e2e/transfer.spec.ts e2e/transfer-fszd.spec.ts e2e/transfer-report.spec.ts e2e/import-review.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
- **Integration request:** Delivered in the working tree on 2026-11-20. Evidence is in
  [the slice record](slices/2026-11-20-delimited-transfer-grammar.md). The OpenAPI snapshot
  and generated client were regenerated; there is no schema or migration change.

### WS-2026-11-20-browse-sidebar-stack

- **Slice:** Browse filter sidebar stack and full tree (ADR 0159)
- **Owner:** fsrs-cards-browse-sidebar
- **Status:** closed
- **Integrator:** fsrs-cards-browse-sidebar
- **Owned paths (write):**
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/shell/tagTree.ts`
  - `apps/workbench/src/shell/sidebarStack.ts`
  - `apps/workbench/src/shell/sidebarStackLayout.ts`
  - `apps/workbench/src/shell/sidebar/SidebarStack.tsx`
  - `apps/workbench/tests/tagTree.test.ts`
  - `apps/workbench/tests/browseSectionStack.test.ts`
  - `apps/workbench/tests/sidebarStack.test.ts`
  - `apps/workbench/tests/browseMenuModel.test.ts`
  - `apps/workbench/e2e/browse-filters.spec.ts`
  - `apps/workbench/e2e/decks-sidebar.spec.ts`
  - `docs/help/browse.md`
  - `docs/architecture/workbench.md`
  - `docs/decisions/0159-browse-sidebar-section-stack.md`
  - `docs/tasks/slices/2026-11-20-browse-sidebar-stack.md`
- **Shared files needed (no write):**
  - `apps/workbench/src/shell/ContextualSidebar.tsx` — integrator: fsrs-cards-browse-sidebar
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-browse-sidebar
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-browse-sidebar
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-browse-sidebar
  - `docs/README.md` — integrator: fsrs-cards-browse-sidebar
  - `docs/decisions/README.md` — integrator: fsrs-cards-browse-sidebar
- **Scoped verification:**
  - `pnpm workbench:typecheck`
  - `pnpm workbench:test`
  - `pnpm workbench:build`
  - `cd apps/workbench && pnpm exec playwright test e2e/browse-*.spec.ts`
  - `cd apps/workbench && pnpm exec playwright test e2e/decks-sidebar.spec.ts e2e/decks-tree.spec.ts e2e/overview.spec.ts e2e/shell-boot.spec.ts e2e/notes-authoring.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
- **Integration request:** Delivered in the working tree on 2026-11-20. Evidence is in
  [the slice record](slices/2026-11-20-browse-sidebar-stack.md). No API, OpenAPI,
  generated-client, schema, or migration change.

### WS-2026-11-20-browse-match-selection

- **Slice:** Browse whole-match selection (ADR 0158)
- **Owner:** fsrs-cards-browse-match
- **Status:** closed
- **Integrator:** fsrs-cards-browse-match
- **Owned paths (write):**
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/tests/browseMenuModel.test.ts`
  - `apps/workbench/e2e/browse-pager.spec.ts`
  - `docs/help/browse.md`
  - `docs/architecture/workbench.md`
  - `docs/decisions/0158-browser-match-set-selection.md`
  - `docs/tasks/slices/2026-11-20-browse-match-selection.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-browse-match
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-browse-match
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-browse-match
  - `docs/README.md` — integrator: fsrs-cards-browse-match
  - `docs/decisions/README.md` — integrator: fsrs-cards-browse-match
- **Scoped verification:**
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/browseMenuModel.test.ts`
  - `pnpm workbench:test`
  - `pnpm workbench:build`
  - `cd apps/workbench && pnpm exec playwright test e2e/browse-pager.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
- **Integration request:** Delivered in the working tree on 2026-11-20. Workbench
  typecheck, 33 targeted Vitest tests, 966 full workbench tests, the production build, the
  two-test pager Playwright spec, `docs:generate`/`docs:check`, and the 17 documentation
  and ownership architecture tests passed. Evidence is in
  [the slice record](slices/2026-11-20-browse-match-selection.md). No API, OpenAPI,
  generated client, schema, or migration change.

### WS-2026-11-19-transfer-redesign

- **Slice:** Import/export redesign, slices 0–12 (ADRs 0156, 0157)
- **Owner:** fsrs-cards-transfer-redesign
- **Status:** closed
- **Integrator:** fsrs-cards-transfer-redesign
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/src/fsrs_cards_api/modules/content/`
  - `apps/api/tests/unit/import_export/`
  - `apps/api/tests/integration/transfer/`
  - `apps/api/tests/integration/content/`
  - `scripts/split_fszc.py`
  - `scripts/split_fszd.py`
  - `scripts/make_fszc_sample.py`
  - `scripts/make_fszc_set_sample.py`
  - `packages/api-client/src/client.ts`
  - `packages/api-client/tests/client.test.ts`
  - `apps/workbench/src/panels/transfer/`
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/noteEditor/NoteEditor.tsx`
  - `apps/workbench/src/shell/transferExport.ts`
  - `apps/workbench/src/shell/browseNotesIntent.ts`
  - `apps/workbench/src/shell/ExportMenu.tsx`
  - `apps/workbench/src/shell/events.ts`
  - `apps/workbench/src/shell/Workbench.tsx`
  - `apps/workbench/src/shell/deckTree/DeckTreeProvider.tsx`
  - `apps/workbench/src/platform/saveStream.ts`
  - `apps/workbench/src/platform/saveLocation.ts`
  - `apps/workbench/src/platform/types.ts`
  - `apps/workbench/src/platform/browser.ts`
  - `apps/workbench/src/platform/tauri.ts`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `docs/decisions/0156-unified-transfer-surface.md`
  - `docs/decisions/0157-uworld-v2-and-split-sets.md`
  - `docs/tasks/slices/2026-11-19-transfer-redesign*.md`
  - `docs/help/transfer.md`
  - `docs/architecture/database.md`
  - `docs/architecture/workbench.md`
  - `docs/architecture/overview.md`
  - `docs/architecture/synchronization.md`
  - `docs/product/PROJECT_BRIEF.md`
  - `docs/testing.md`
  - `CLAUDE.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-transfer-redesign
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-transfer-redesign
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-transfer-redesign
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-transfer-redesign
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-transfer-redesign
  - `docs/README.md` — integrator: fsrs-cards-transfer-redesign
  - `docs/decisions/README.md` — integrator: fsrs-cards-transfer-redesign
  - `apps/api/tests/architecture/` — integrator: fsrs-cards-transfer-redesign
- **Scoped verification:**
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `cd apps/api && uv run pytest tests/unit/import_export tests/integration/transfer tests/integration/content -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm ci:frontend`
  - `cd apps/workbench && pnpm exec playwright test e2e/transfer.spec.ts e2e/transfer-fsz.spec.ts e2e/transfer-fszd.spec.ts e2e/transfer-fszc.spec.ts e2e/transfer-fszc-set.spec.ts e2e/transfer-report.spec.ts e2e/import-review.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/test_openapi_snapshot.py -q`
- **Integration request:** Delivered 2026-11-19 on branch `transfer-redesign`
  (`466b72e..2f947c7`, plus the documentation commit). Evidence and per-slice commits are in
  `docs/tasks/slices/2026-11-19-transfer-redesign.md`.

### WS-2026-11-18-content-recycle-bin

- **Slice:** Slice 32 — Cards and notes Recycle Bin (ADR 0152)
- **Owner:** fsrs-cards-1a
- **Status:** closed
- **Integrator:** fsrs-cards-1a
- **Owned paths (write):**
  - `apps/api/migrations/versions/0047_content_recycle_bin.py`
  - `apps/api/src/fsrs_cards_api/modules/recycle_bin/`
  - `apps/api/src/fsrs_cards_api/infrastructure/recycle_bin/`
  - `apps/api/src/fsrs_cards_api/modules/content/`
  - `apps/api/src/fsrs_cards_api/infrastructure/content/`
  - `apps/api/src/fsrs_cards_api/modules/retrieval/`
  - `apps/api/src/fsrs_cards_api/infrastructure/retrieval/`
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/src/fsrs_cards_api/modules/assistant/service.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py`
  - `apps/api/src/fsrs_cards_api/app_factory.py`
  - `apps/api/src/fsrs_cards_api/composition.py`
  - `apps/api/src/fsrs_cards_api/shared/errors.py`
  - `apps/api/tests/integration/recycle_bin/`
  - `apps/api/tests/integration/test_migration_0047.py`
  - `apps/workbench/src/panels/recycle-bin/`
  - `apps/workbench/src/shell/ConfirmDialog.tsx`
  - `apps/workbench/src/shell/ConfirmDialog.module.css`
  - `apps/workbench/src/shell/layout/schema.ts`
  - `apps/workbench/src/shell/activities.ts`
  - `apps/workbench/src/shell/ActivityBar.tsx`
  - `apps/workbench/src/shell/Workbench.tsx`
  - `apps/workbench/src/shell/events.ts`
  - `apps/workbench/src/shell/help.ts`
  - `apps/workbench/src/panels/browse/BrowsePanel.tsx`
  - `apps/workbench/tests/recycleBinModel.test.ts`
  - `apps/workbench/e2e/recycle-bin.spec.ts`
  - `apps/workbench/e2e/browse-interaction.spec.ts`
  - `packages/api-client/src/client.ts`
  - `packages/api-client/tests/client.test.ts`
  - `docs/decisions/0152-content-recycle-bin.md`
  - `docs/tasks/slices/2026-11-18-content-recycle-bin.md`
  - `docs/help/recycle-bin.md`
  - `docs/help/browse.md`
  - `docs/help/note-editor.md`
  - `docs/architecture/database.md`
  - `docs/architecture/domain-model.md`
  - `docs/architecture/workbench.md`
  - `docs/architecture/overview.md`
  - `docs/architecture/scheduling.md`
  - `docs/product/PROJECT_BRIEF.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-1a
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-1a
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-1a
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-1a
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-1a
  - `docs/README.md` — integrator: fsrs-cards-1a
  - `docs/decisions/README.md` — integrator: fsrs-cards-1a
  - `apps/api/tests/architecture/` — integrator: fsrs-cards-1a
- **Scoped verification:**
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `cd apps/api && uv run pytest tests/integration/recycle_bin tests/integration/content tests/integration/sessions tests/integration/transfer tests/integration/maintenance tests/integration/test_migration_0047.py tests/integration/test_migrations.py tests/architecture tests/test_openapi_snapshot.py -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm workbench:e2e -- recycle-bin.spec.ts browse-interaction.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** Delivered in the working tree on 2026-11-18. Backend ruff/mypy, the scoped integration suites, 904 workbench tests, the recycle-bin and Browse Playwright specs, and the documentation checks passed.

Archive closed records here, newest first, and remove their active claims. Do not leave a
stale active record.

### WS-2026-11-17-full-collection-export

- **Slice:** Slice 31 — Full collection export/import (`.fsz`), ADR 0151
- **Owner:** fsrs-cards-62
- **Status:** closed
- **Integrator:** fsrs-cards-62
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/src/fsrs_cards_api/modules/media/`
  - `apps/api/src/fsrs_cards_api/infrastructure/media/`
  - `apps/api/src/fsrs_cards_api/shared/media_references.py`
  - `apps/api/tests/unit/import_export/`
  - `apps/api/tests/integration/transfer/`
  - `apps/api/tests/integration/media/`
  - `apps/workbench/src/panels/transfer/`
  - `apps/workbench/src/panels/media/`
  - `apps/workbench/src/platform/saveStream.ts`
  - `apps/workbench/src/platform/download.ts`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/transfer-fsz.spec.ts`
  - `apps/workbench/e2e/transfer-fszd.spec.ts`
  - `scripts/split_fszd.py`
  - `docs/decisions/0151-full-collection-archive.md`
  - `docs/tasks/slices/2026-11-17-full-collection-export.md`
  - `docs/architecture/database.md`
  - `docs/architecture/workbench.md`
  - `docs/architecture/overview.md`
  - `docs/help/transfer.md`
  - `docs/help/media.md`
  - `docs/help/backups.md`
  - `docs/product/PROJECT_BRIEF.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-62
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-62
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-62
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-62
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-62
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-62
  - `docs/README.md` — integrator: fsrs-cards-62
  - `docs/decisions/README.md` — integrator: fsrs-cards-62
  - `docs/testing.md` — integrator: fsrs-cards-62
- **Scoped verification:**
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `cd apps/api && uv run pytest tests/unit/import_export tests/integration/transfer tests/integration/media -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm --filter @fsrs-cards/workbench e2e e2e/transfer-fszd.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`
- **Integration request:** integrated in the working tree on 2026-11-18. Backend full suite,
  scoped suites, ruff, mypy, OpenAPI/client regeneration, workbench typecheck/tests/build,
  the `.fsz` Playwright spec, and documentation checks passed. Evidence:
  `docs/tasks/slices/2026-11-17-full-collection-export.md`.

### WS-2026-11-17-profile-lifecycle

- **Slice:** Profile lifecycle — never-empty registry and last-profile replacement (ADR 0150)
- **Owner:** Claude Code (profile-lifecycle)
- **Status:** closed
- **Integrator:** Claude Code (profile-lifecycle)
- **Owned paths (write):**
  - `apps/desktop/src-tauri/src/profiles.rs`
  - `apps/desktop/src-tauri/src/backend.rs`
  - `apps/workbench/src/shell/profile/`
  - `apps/workbench/src/panels/settings/ProfileSettingsSection.tsx`
  - `apps/workbench/tests/profileModel.test.ts`
  - `docs/decisions/0150-never-empty-profile-registry.md`
  - `docs/architecture/overview.md`
  - `docs/architecture/database.md`
  - `docs/architecture/workbench.md`
  - `docs/help/profiles.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/tasks/slices/` — integrator: Claude Code (profile-lifecycle)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/testing.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/README.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/decisions/README.md` — integrator: Claude Code (profile-lifecycle)
- **Scoped verification:**
  - `cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check`
  - `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`
  - `pnpm desktop:check`
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`
  - `pnpm workbench:build`
  - `cd apps/api && uv run pytest tests/integration/profiles -q`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-17; evidence in
  `docs/tasks/slices/2026-11-17-last-profile-lifecycle.md`. `cargo test` 35 passed,
  profileModel Vitest 13 passed, `tests/integration/profiles` 10 passed, workbench
  typecheck/build and `desktop:check` passed. Packaged desktop drill not run.

### WS-2026-11-14-adaptive-embedding

- **Slice:** Adaptive embedding provider policy (ADR 0145)
- **Owner:** Claude Code (adaptive-embedding)
- **Status:** closed
- **Integrator:** Claude Code (adaptive-embedding)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/retrieval/`
  - `apps/api/tests/unit/retrieval/`
  - `apps/api/tests/integration/retrieval/`
  - `apps/api/scripts/benchmark_embedding.py`
  - `apps/api/scripts/simulate_semantic_searches.py`
  - `apps/api/src/fsrs_cards_api/modules/retrieval/ports.py`
  - `apps/api/src/fsrs_cards_api/modules/retrieval/service.py`
  - `apps/api/src/fsrs_cards_api/composition.py`
  - `docs/decisions/0145-adaptive-embedding-provider-policy.md`
  - `docs/tasks/slices/2026-11-14-adaptive-embedding-policy.md`
  - `docs/architecture/assistant.md`
  - `deploy/README.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/testing.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/README.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/decisions/README.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (adaptive-embedding)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/retrieval tests/integration/retrieval -q`
  - `cd apps/api && uv run pytest tests/unit/retrieval/test_policy.py -q`
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-14; evidence in
  `docs/tasks/slices/2026-11-14-adaptive-embedding-policy.md`. No schema, migration,
  OpenAPI, or workbench change.

### WS-2026-11-13-gpu-embedding

- **Slice:** GPU embedding execution provider (ADR 0143)
- **Owner:** Claude Code (gpu-embedding)
- **Status:** closed
- **Integrator:** Claude Code (gpu-embedding)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/retrieval/`
  - `apps/api/tests/unit/retrieval/`
  - `apps/api/tests/integration/retrieval/`
  - `apps/api/scripts/benchmark_embedding.py`
  - `apps/api/pyproject.toml`
  - `apps/api/uv.lock`
  - `apps/desktop/backend/fsrs_cards_api.spec`
  - `scripts/build_desktop_backend.py`
  - `scripts/smoke_desktop_backend.py`
  - `docs/decisions/0143-gpu-embedding-execution-provider.md`
  - `docs/tasks/slices/2026-11-13-gpu-embedding.md`
  - `docs/architecture/assistant.md`
  - `deploy/README.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (gpu-embedding)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (gpu-embedding)
  - `docs/testing.md` — integrator: Claude Code (gpu-embedding)
  - `docs/README.md` — integrator: Claude Code (gpu-embedding)
  - `docs/decisions/README.md` — integrator: Claude Code (gpu-embedding)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (gpu-embedding)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/retrieval tests/integration/retrieval -q`
  - `cd apps/api && uv run pytest tests/unit -q`
  - `pnpm ci:backend`
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `cd apps/api && uv run pytest tests/architecture tests/test_openapi_snapshot.py -q`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
  - `pnpm docs:check`
  - `pnpm desktop:backend:build`; `pnpm desktop:smoke`; `pnpm desktop:bundle`
- **Integration request:** Delivered 2026-11-13; evidence in
  `docs/tasks/slices/2026-11-13-gpu-embedding.md`. No schema, migration, or OpenAPI
  change. `pnpm ci:backend` passed (1,003 passed, 7 skipped) with the concurrently
  delivered review-log slices in the same tree.

### WS-2026-11-13-review-log-id-blob

- **Slice:** Slice 24 — `log_id` as a 16-byte BLOB (ADR 0144)
- **Owner:** Claude Code (review-log compaction)
- **Status:** closed
- **Integrator:** Claude Code (review-log compaction)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/types.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/models.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/sessions/models.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/reviews/models.py`
  - `apps/api/migrations/versions/0046_review_log_id_blob.py`
  - `apps/api/tests/integration/test_migration_0046.py`
  - `apps/api/tests/integration/test_migrations.py`
  - `apps/api/tests/integration/test_desktop_entry.py`
  - `apps/api/tests/integration/maintenance/test_maintenance_api.py`
  - `apps/api/tests/integration/transfer/test_transfer.py`
  - `apps/api/tests/unit/backup/test_backup_service.py`
  - `docs/architecture/database.md`
  - `docs/testing.md`
  - `docs/decisions/0144-review-log-id-blob.md`
- **Shared files needed (no write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/ownership.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slices/` — integrator: Claude Code (review-log compaction)
  - `docs/README.md` — integrator: Claude Code (review-log compaction)
  - `docs/decisions/README.md` — integrator: Claude Code (review-log compaction)
- **Scoped verification:**
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `cd apps/api && uv run pytest tests/architecture tests/integration/test_migrations.py tests/integration/test_migration_0046.py tests/integration/fsrs_store tests/integration/test_desktop_entry.py tests/integration/maintenance tests/integration/transfer tests/unit/backup -q`
  - `pnpm docs:check`
  - `pnpm openapi:export` with an empty generated diff
  - `pnpm ci:postgres` when `TEST_POSTGRES_URL` is set
- **Integration request:** Delivered 2026-11-13; evidence in
  `docs/tasks/slices/2026-11-13-review-log-id-blob.md`. The compaction program is complete.

### WS-2026-11-13-review-log-compact

- **Slice:** Slice 23 — Lossless local encodings and merged index (ADR 0142)
- **Owner:** Claude Code (review-log compaction)
- **Status:** closed
- **Integrator:** Claude Code (review-log compaction)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/`
  - `apps/api/src/fsrs_cards_api/infrastructure/content/browser_index.py`
  - `apps/api/migrations/versions/0045_review_log_compact.py`
  - `apps/api/tests/integration/test_migration_0045.py`
  - `apps/api/tests/integration/test_migrations.py`
  - `apps/api/tests/integration/fsrs_store/`
  - `apps/api/tests/integration/postgres/test_postgres_store.py`
  - `apps/api/tests/integration/test_desktop_entry.py`
  - `apps/api/tests/integration/maintenance/test_maintenance_api.py`
  - `apps/api/tests/integration/transfer/test_transfer.py`
  - `apps/api/tests/unit/backup/test_backup_service.py`
  - `apps/api/tests/integration/content/search_corpus.py`
  - `docs/architecture/database.md`
  - `docs/testing.md`
  - `docs/decisions/0142-review-log-compaction.md`
- **Shared files needed (no write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/ownership.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slices/` — integrator: Claude Code (review-log compaction)
  - `docs/README.md` — integrator: Claude Code (review-log compaction)
  - `docs/decisions/README.md` — integrator: Claude Code (review-log compaction)
- **Scoped verification:**
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `cd apps/api && uv run pytest tests/architecture tests/integration/test_migrations.py tests/integration/test_migration_0045.py tests/integration/fsrs_store tests/integration/test_desktop_entry.py tests/integration/maintenance tests/integration/transfer tests/unit/backup -q`
  - `pnpm docs:check`
  - `pnpm openapi:export` with an empty generated diff
  - `pnpm ci:postgres` when `TEST_POSTGRES_URL` is set
- **Integration request:** Delivered 2026-11-13; evidence in
  `docs/tasks/slices/2026-11-13-review-log-compact.md`. Slice 24 is not started.

### WS-2026-11-13-review-log-benchmark

- **Slice:** Slice 22 — Review-log benchmark harness (ADR 0142 program)
- **Owner:** Claude Code (review-log compaction)
- **Status:** closed
- **Integrator:** Claude Code (review-log compaction)
- **Owned paths (write):**
  - `apps/api/scripts/benchmark_review_logs.py`
  - `apps/api/tests/integration/test_review_log_benchmark.py`
- **Shared files needed (no write):**
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/ownership.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slices/` — integrator: Claude Code (review-log compaction)
  - `docs/README.md` — integrator: Claude Code (review-log compaction)
  - `docs/testing.md` — integrator: Claude Code (review-log compaction)
- **Scoped verification:**
  - `cd apps/api && uv run ruff check scripts/benchmark_review_logs.py tests/integration/test_review_log_benchmark.py`
  - `cd apps/api && uv run mypy src`
  - `cd apps/api && uv run pytest tests/integration/test_review_log_benchmark.py -q`
  - `cd apps/api && uv run pytest tests/architecture/test_ownership.py -q`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-13; evidence in
  `docs/tasks/slices/2026-11-13-review-log-benchmark.md`. Slice 23 is not started.
