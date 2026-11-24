---
title: "Calibration export loading and stored grade models"
summary: "Load a local calibration observations export, fit the personalized grade model, store only aggregate model data with migration 0054, and let plans and comparisons reuse it by id."
status: "Delivered"
date: "2026-11-24"
adrs: "0191"
schema: "52"
---

# Calibration export loading and stored grade models

## Objective

Close the optimizer handoff's remaining app item: load an
`exam_calibration_observations/1` export behind an app adapter and stop
refitting on every request. The export is local-only; the app persists only the
aggregate fitted model, never review rows.

## Changes

- `infrastructure/exam_optimizer/artifacts.py` validates an export, checks its
  `user_id` matches the caller, loads it with
  `load_calibration_observations`, fits with
  `select_grade_model(..., personalized_opt_in=True)`, and returns aggregate
  model/disclosure/export data. `fitted_model_from_artifact` reconstructs a
  stored model with `FittedGradeModel.from_dict`.
- Migration `0054_exam_grade_models` adds `exam_grade_models` and bumps schema
  51 → 52 with model provenance, sufficiency counts, and three aggregate JSON
  columns; `(user_id, artifact_hash)` is unique so re-uploading the same export
  reuses the row.
- `POST /v1/exam-plans/grade-models` accepts a JSON file, rejects non-local
  auth modes with `local_only`, and returns 422 `grade_model_unavailable` with
  the optimizer's warnings for an unfit sample. `GET /v1/exam-plans/grade-models`
  and `GET .../{artifact_id}` list metadata only.
- Plan and comparison schemas accept `grade_model_artifact_id`. The service
  resolves it, loads the aggregate model, passes it through the adapter, and
  stores only the id in the request JSON so Replan and Rolling replan reuse it.
- The adapter treats a stored model as an explicit opt-in; greedy requests that
  opted in or used a stored model warn `personalized_model_greedy_no_effect`.
- The Exam planner adds a local-only **Load calibration export** file input, a
  **Stored grade model** selector, and a note that review rows are read and
  discarded while only aggregate probabilities are saved. The selection flows
  into plan and comparison requests.
- `docs/architecture/database.md`, `scheduling.md`, and the planner help page
  describe the table, local-only rule, and reuse.

## Not in this slice

- No hosted loading; `AUTH_MODE=bearer` refuses the endpoint.
- No delete/rename UI for stored models, and no automatic expiry.
- No model pooling, FSRS transition fitting, or population claims.
- No scheduling or review-path change; plans remain advisory and read-only.

## Verification

- `cd apps/api && uv run pytest tests/unit/exam_optimizer
  tests/integration/exam_planning tests/integration/exam_compare
  tests/integration/test_migrations.py tests/architecture -q` passes against the 0.2.0 optimizer pin
  `76676c94`.
- `uv run ruff check .` and `uv run mypy src` pass.
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`, and
  `pnpm client:test` pass; the generated contract includes
  `GradeModelArtifactOut` and `grade_model_artifact_id`.
- `pnpm workbench:typecheck`, the full Vitest suite, and the workbench build
  pass.
- Playwright `grade-model-artifact.spec.ts`, `exam-planner.spec.ts`, and
  `exam-compare.spec.ts` pass.
- `pnpm docs:generate` and `pnpm docs:check` pass.
