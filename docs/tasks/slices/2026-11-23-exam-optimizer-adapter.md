---
title: "Read-only fsrs-exam-optimizer adapter"
summary: "Add the optimizer as an editable dependency behind one app-owned adapter that builds read-only snapshots and scenarios; Gate 2 proves a valid snapshot and a feasible greedy plan with zero writes."
status: "Delivered"
date: "2026-11-23"
adrs: "0174"
schema: "48"
---

# Read-only fsrs-exam-optimizer adapter

## Objective

Start the optimizer integration with the smallest safe slice: an app-owned read-only
adapter that maps the current library to the optimizer's neutral contracts, without adding
an API route, UI, plan persistence, or any review-path change.

## Changes

- Added `fsrs-exam-optimizer` 0.1 as an editable dependency and pinned it in CI
  (`FSRS_EXAM_OPTIMIZER_REPOSITORY` / `FSRS_EXAM_OPTIMIZER_REF`).
- Added `infrastructure/exam_optimizer/`:
  - `snapshot.py` — reads `cards`, `presets`, `user_settings`, and the `browser_cards`
    projection; passes effective retention, deck/tag/scope metadata, suspension/burial
    flags, and a stable source fingerprint.
  - `scenario.py` — builds `ExamScenario` from the user's timezone/day-start settings and
    an explicit exam request.
  - `result.py` — maps `ScheduleResult` to an app-owned `ExamPlanView`.
  - `factory.py` — `optimize_for_user` composes snapshot, scenario, and the greedy engine.
- Added an architecture test that confines `fsrs_exam_optimizer` imports to the adapter.
- Added Gate 2 integration tests on a real temporary SQLite library: a reviewed card is
  mapped as `REVIEW`, and a greedy plan selects it while card rows and review-log counts
  stay unchanged.
- Added the optimizer to deploy staging, the Docker image, the PyInstaller spec, and the
  desktop sibling checks.

## Not in this slice

- No API route, pane, plan store, staleness, Study Mode behavior, or rolling replan.
- No Monte Carlo engine. The library's `optimizer=` argument will switch engines later.
- No behavior-model fitting; F-01 remains relevant before real-history fitting or live use.

## Verification

- Gate 2 tests: `apps/api/tests/integration/exam_optimizer/` — **2 passed**.
- Architecture: import boundary, documentation, help coverage, and ownership — **26 passed**.
- Backend: `pnpm ci:backend` — ruff and mypy clean; **1246 passed, 7 skipped**.
- Frontend: `pnpm ci:frontend` passed (no frontend production change).
- Contract: no API change; the OpenAPI snapshot and generated client are unchanged.
- Desktop: frozen backend rebuilt with the optimizer bundled; `pnpm desktop:smoke` passed at
  schema 48; `cargo check` passed with an isolated target directory (the default target was
  locked by another process).
- Deploy: `scripts/prepare_deploy_context.py` stages both siblings and rewrites their paths.
- Documentation: `pnpm docs:generate`, `pnpm docs:check`, and the architecture gates passed.
- CI pin: `FSRS_EXAM_OPTIMIZER_REPOSITORY=gersapa/fsrs-exam-optimizer`,
  `FSRS_EXAM_OPTIMIZER_REF=33881b1e895c18214ce410c655209c5413acdb50` (re-verified after
  the four-policy/Monte Carlo landing).
