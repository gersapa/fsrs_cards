---
title: "Workstream Ownership"
summary: "Active ownership register, concurrency rules, and scoped verification matrix; closed records are archived."
status: "Active"
date: "2026-12-05"
---

# Workstream Ownership

- **Status:** Active ownership register and concurrency rules; adopted 2026-11-13
  ([ADR 0138](../decisions/0138-workstream-parallel-delivery.md)). Closed records are in
  the [documentation archive](../archive/README.md).
- **Date:** 2026-12-05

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

### WS-2026-12-09-review-history-card-frame

- **Slice:** Card frame dates in Review history
- **Owner:** Repetition history window metadata
- **Status:** active
- **Integrator:** Repetition history window metadata
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/reviews/`
  - `apps/api/tests/integration/reviews/`
  - `apps/workbench/src/shell/ReviewHistoryDialog.tsx`
  - `apps/workbench/src/shell/ReviewHistoryDialog.module.css`
  - `apps/workbench/src/shell/reviewHistory.ts`
  - `apps/workbench/tests/reviewHistory.test.ts`
  - `apps/workbench/e2e/review-history.spec.ts`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: this session
  - `packages/api-client/src/generated/schema.d.ts` — integrator: this session
  - `packages/api-client/src/client.ts` — integrator: this session
  - `docs/help/review.md` — integrator: this session
  - `docs/tasks/slice-roadmap.md` — integrator: this session
  - `docs/tasks/ownership.md` — integrator: this session
  - `docs/tasks/slices/2026-12-09-review-history-card-frame.md` — integrator: this session
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/reviews/test_card_history.py -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm workbench:e2e -- e2e/review-history.spec.ts`
  - `pnpm docs:check` and the documentation tests
- **Integration request:** No shared-file request; this session is the integrator.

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

### WS-2026-12-09-review-stats-sidebar

- **Slice:** Review stats sidebar (ADR 0249)
- **Owner:** fsrs-cards-76
- **Status:** closed
- **Integrator:** fsrs-cards-76
- **Owned paths (write):**
  - `apps/workbench/src/panels/review/`
  - `apps/workbench/tests/reviewStats.test.ts`
  - `apps/workbench/e2e/session-review.spec.ts`
  - `apps/api/src/fsrs_cards_api/modules/reviews/`
  - `apps/api/tests/integration/reviews/`
  - `apps/api/tests/unit/reviews/`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-76
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-76
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-76
  - `docs/help/review.md` — integrator: fsrs-cards-76
  - `docs/architecture/workbench.md` — integrator: fsrs-cards-76
  - `docs/architecture/overview.md` — integrator: fsrs-cards-76
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-76
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-76
  - `docs/decisions/0249-review-card-stats-context.md` — integrator: fsrs-cards-76
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/integration/reviews/test_card_context.py tests/integration/reviews/test_card_history.py tests/unit/reviews/test_card_stats.py -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm workbench:e2e -- e2e/session-review.spec.ts`
- **Integration request:** Integrated in this session: backend context stats, generated
  client, Review stats sidebar, tests, and docs. No migration or schema change.

Closed records are archived by date in
[December 2026](../archive/ownership-closed-2026-12.md),
[late November 2026](../archive/ownership-closed-2026-11-late.md), and
[mid-November 2026](../archive/ownership-closed-2026-11-early.md). Read them only
when tracing an earlier workstream.
