---
title: "App consumption: persisted grade-model provenance"
summary: "Stamp model provenance on activated exam plans with migration 0053, add the comparison opt-in checkbox, replace the stale real-fitting refusal copy, and move the optimizer pin to c6ada86."
status: "Delivered"
date: "2026-11-23"
adrs: "0190"
schema: "51"
---

# App consumption: persisted grade-model provenance

## Objective

Finish the app side of the optimizer's app-consumption handoff. The request
flag, adapter selection, and disclosure already shipped in ADR 0188; this slice
adds the persisted provenance the handoff and ADR 0187 require, the
comparison's own opt-in control, the corrected readiness copy, and the pin move
to the library commit containing the export loader and selection API.

## Changes

- `infrastructure/exam_optimizer/selection.py` adds `grade_model_disclosure`,
  which flattens the optimizer's `selection.to_dict()` with top-level `source`,
  `artifact_hash`, and `label`. A fallback selection records `fallback` and no
  artifact hash.
- `optimize_for_user`, `compare_for_user`, `evaluate_policy_for_user`, and
  `rolling_replan_for_user` use the disclosure. Greedy plans no longer receive a
  grade model, and an opted-in greedy plan warns
  `personalized_model_greedy_no_effect` so the option is not silently inert.
- `exam_plans` gains `grade_model_id`, `grade_model_version`,
  `grade_model_source`, `grade_model_artifact_hash`, `grade_model_label`, and
  `grade_model_personalized`. Migration `0053_exam_plan_grade_model_provenance`
  adds the columns and bumps schema 50 → 51; `EXPECTED_SCHEMA_VERSION` and
  `EXPECTED_ALEMBIC_REVISION` move with it.
- `ExamPlanRecord`/`SqlExamPlanRepository` persist the stamp; the plan's result
  JSON and request JSON are unchanged in shape apart from the flattened fields.
- `PolicyComparisonSection` gains a default-off checkbox, **Use my review
  history to personalize this comparison**, bound to the planner flag; the
  notice shows the label/source/artifact prefix when present.
- `REAL_FITTING_GATE`, the readiness/export docstrings, and the calibration CLI
  now state that personalized fitting is opt-in and sample-gated. Stale
  "refused until SLICE-07B" text in the operational docs is corrected.
- `FSRS_EXAM_OPTIMIZER_REF` moves to
  `c6ada8616b935ba73f5a723779e8dab36d280139`; `820a4e3` contains the loader and
  learning-curve APIs and `c6ada86` is the docs handoff merge on master.

## Not in this slice

- No model artifact is stored or loaded; the fit is in memory per request.
- The app does not yet load an exported observations artifact into the
  optimizer; that remains the open item in the optimizer handoff.
- No scheduling or review-path change; plans remain advisory and read-only.
- No change to the optimizer's sufficiency thresholds or fallback default.

## Verification

- `cd apps/api && uv run pytest tests/unit/exam_optimizer
  tests/integration/exam_compare tests/integration/exam_planning
  tests/integration/test_migrations.py tests/architecture -q` passes.
- `uv run ruff check .` and `uv run mypy src` pass.
- `pnpm workbench:typecheck` and the full Vitest suite pass (1203 tests).
- `pnpm openapi:export` produces no contract diff; `pnpm client:typecheck` and
  `pnpm client:test` pass.
- Targeted Playwright specs (`exam-planner.spec.ts`, `exam-compare.spec.ts`)
  pass.
- The GitHub repository variable `FSRS_EXAM_OPTIMIZER_REF` is set to
  `c6ada8616b935ba73f5a723779e8dab36d280139`.
