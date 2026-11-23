---
title: "Retire exam_revision and the old exam planner"
summary: "Remove the exam_revision dependency, planning tables, /v1/plans API, Planner pane, and plan-driven Study Mode state; keep RSD and a dormant Exam option; bump the schema to 48."
status: "Delivered"
date: "2026-11-22"
adrs: "0172"
schema: "48"
---

# Retire exam_revision and the old exam planner

## Objective

Remove the superseded `exam_revision` planning integration completely so the new
`fsrs-exam-optimizer` can be integrated against a clean boundary in a later slice. The owner
accepted losing the Planner pane, plan-driven Study Mode state, and existing plan history.

## Changes

- Deleted the backend planning module, infrastructure, `/v1/plans*` routes, planning tests,
  and the ahead/filtered staleness hook.
- Added migration `0050_retire_exam_planning`, which drops the six `revision_*` tables and
  bumps the library schema to **48**; the downgrade recreates the tables so the migration
  chain still round-trips.
- Removed `exam_revision` from `apps/api/pyproject.toml`, `uv.lock`, health, errors,
  recycle-bin cleanup, Library JSON, `.fsz`/`.fszd` archives, `split_fszd.py`, CI checkout,
  deploy staging, Dockerfile, and the PyInstaller spec.
- Deleted the Planner panel, activity, command, help topic, and tests. Added layout
  version 10 with a v9→v10 migration that drops planner panels, remaps the activity to
  Home, repairs the active panel, and clears Dockview state.
- Kept RSD: `defaultRsdDate(now)` always returns today + 30 and no longer queries a plan.
- Kept the SRS/Exam Study Mode selector; Exam is visible, disabled, and never calls a plan
  endpoint.
- Added ADR 0172, superseding ADR 0006 and 0020 and amending the dependent records.

## Consequences

- Existing plan history is destroyed; there is no data migration.
- Older `.fsz`/`.fszd` archives that declare `revision_*` sections are rejected by the
  manifest allowlist because the archive format is not yet stable.
- No exam planning exists until the read-only optimizer pane is integrated.

## Verification

- Backend: `pnpm ci:backend` — ruff and mypy clean; **1243 passed, 7 skipped**.
- Migration: `uv run pytest tests/architecture/test_migration_heads.py
  tests/integration/test_migrations.py -q` passed; disposable `upgrade head` →
  `downgrade base` → `upgrade head` passed.
- Contract: `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`
  (clean), and `pnpm client:test` (54 passed); the generated contract has no `/v1/plans`
  or `exam_revision_version`.
- Frontend: `pnpm workbench:typecheck`, `pnpm workbench:test` (132 files, 1161 tests),
  `pnpm workbench:build`, and `pnpm ci:frontend`.
- Documentation: `pnpm docs:generate`, `pnpm docs:check`, and
  `tests/architecture/test_documentation.py` + `test_help_coverage.py` (17 passed).
- Desktop: frozen backend rebuilt; `pnpm desktop:check` and `pnpm desktop:smoke` passed at
  schema 48.
- PostgreSQL: the gated suite was not run because `TEST_POSTGRES_URL` is not configured.

The modified Playwright specs (`shell-boot`, `shell-layout`, `decks-sidebar`,
`theme-contrast`) pass. The full E2E run leaves two failures unrelated to this slice:
`assistant-inbox.spec.ts` cannot find the semantic-index button (local embedding model
availability), and `transfer-fszc.spec.ts` cannot create a custom note type named "Uworld
Qbank" because the built-in Uworld Qbank name is reserved. The recycle-bin and notes-editor
failures observed under parallel load pass when rerun serially.

Final evidence is recorded in the roadmap handoff.
