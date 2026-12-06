---
title: "Revision Simulator follow-up scoring depth"
summary: "A 0–2 option lets adaptive Revision Simulator scoring branch follow-up attempts for a more accurate gain estimate; depth 0 stays the default and nothing changes in the schema or API."
status: "Delivered"
date: "2026-12-04"
adrs: "0237"
---

# Revision Simulator follow-up scoring depth

## Objective

Let adaptive Revision Simulator scoring look past the first follow-up when it estimates a
plan's value. Depth 0 keeps the deterministic Good continuation; depths 1 and 2 branch the
follow-up attempts over the grade distribution, trading speed for a more accurate gain.
The option is read-only and scoped to the optimized Forward strategies and Backward runs.

## Changes

- **Backend configuration:** `revision_simulator.json` declares `follow_up_depth` with
  `{"min": 0, "max": 2, "default": 0}`. Config normalization defaults an absent value to 0,
  while an out-of-range or non-integer value is rejected with the standard
  `revision_request_invalid` error. `LEGACY_DEFAULTS` adds the same fallback so old saved
  defaults and requests keep working.
- **Backend runner:** the planning call passes the normalized value to the revision-planner
  library's `Options.follow_up_depth`. It reaches only adaptive scoring: the Forward
  `fsrs_plus_optimized` and `fully_optimized` strategies and every Backward run.
- **Frontend model:** `revisionSimulatorModel.ts` adds `follow_up_depth: 0 | 1 | 2`,
  normalizes legacy payloads to 0, and carries the value through the scenario and saved
  defaults round trip.
- **Frontend panel:** `RevisionSimulatorPanel.tsx` adds a **Follow-up scoring depth** select
  with **Off (assume Good)**, **1 follow-up level**, and **2 follow-up levels**. It is
  disabled for Forward when neither optimized strategy is selected.
- **Tests:** backend unit and integration coverage for the config default, legacy
  normalization, and the runner pass-through; the frontend model test covers defaulting,
  clamping, and saved-default round tripping.
- **Docs:** `docs/help/revision-simulator.md`, `docs/architecture/workbench.md`, ADR 0237,
  and this slice record.

## Compatibility

- Default 0 is bit-identical to the previous behavior, so existing runs and saved defaults
  produce the same results.
- Saved defaults and older clients without the key normalize to 0; a present but invalid
  value (`-1`, `3`, `1.5`, `true`) is rejected with the standard invalid-request error.
- No database, schema, migration, OpenAPI, or generated-client change. Request and result
  payloads remain untyped, so the contract snapshot is untouched.

## Verification

- Targeted backend: `uv run pytest tests/unit/exam_optimizer tests/integration/revision_simulator -q`
  — 86 passed.
- Contract: `uv run pytest tests/test_openapi_snapshot.py -q` — 1 passed; the snapshot is
  unchanged, so no client regeneration was needed.
- Targeted frontend: `vitest run tests/revisionSimulatorModel.test.ts` — 22 passed;
  `pnpm workbench:typecheck` — clean.
- E2E: `playwright test e2e/revision-simulator.spec.ts` — 6 passed, including the new
  control-state test (disabled without an optimized strategy, enabled with one, value
  survives tab switches).
- Scripted smoke: synthetic 24 cards, 2 revision days, 1 worker, only Fully optimized,
  depth 2 — the Forward job succeeded, **Save as default** survived a reload, and switching
  sources preserved each source's value.
- Docs: `pnpm docs:generate`, `pnpm docs:check` — current;
  `uv run pytest tests/architecture/test_documentation.py -q` — 12 passed.
- Full gates: `pnpm ci:backend` — ruff clean, mypy clean (272 files), 1571 passed /
  7 skipped; `pnpm ci:frontend` — client 62 tests, workbench 1358 tests, typechecks and
  build all passed.

## Sibling library handoff

> **Delivered 2026-12-05 in Revision Planner 0.2.0 (`76faaca`); 0.2.1 (`6806e46`) adds
> distribution memoization.** The app pin, lock, `MAX_FOLLOW_UP_DEPTH` validation, and CI ref
> now target 0.2.1. See the
> [dedicated handoff](../../archive/2026-12-05-fsrs-exam-optimizer-follow-up-depth.md).
> The original handoff items remain below for history.

- Add independent depth-1/2 goldens or a non-mirroring oracle; today
  `test_scoring_branching.py::_reference` repeats the implementation policy, and the native
  fast path is excluded (`uses_native_memory=False`).
- Make the relearning-alternative comparison depth-aware: `expected_rating_gain`
  (`scheduler.py:149-154`, used at `:326`/`:358-359`) remains a one-step gain while queue
  ranking uses the branched `_score`.
- Route `_review_leaf` through `self.recall` and memoize `distribution` per child to cut
  depth-2 cost (probe: 79 calls / ~2.6 ms per score vs 6 / ~0.3 ms at depth 0).
- Bump `revision-planner` from 0.1.0 and publish a wheel before a non-editable app install
  can consume the option.
