---
title: "Calibration observations export"
summary: "Write a local-only, read-only calibration observations artifact (schema 1), expose it through the readiness CLI, and defer the grade_model seam."
status: "Delivered"
date: "2026-11-23"
adrs: "0187"
---

# Calibration observations export

## Objective

Give the app a reproducible, portable input for a future per-user exam-model fit:
the eligible, reset-safe `ReviewObservation` rows serialized as a versioned
artifact, produced without writing to the library and without claiming a model
the optimizer cannot yet fit (ADR 0187).

## Changes

- `infrastructure/exam_optimizer/observations.py` adds `eligible_observations`
  (pre-reset episodes in canonical order) and `observations_export_payload`
  (schema `exam_calibration_observations/1`: source, honesty flags, user,
  window, counts, observation DTOs, reset boundaries, minimum-data check, gate
  statement, warnings). Post-reset rows are diagnostics-only.
- `scripts/calibrate_exam_model.py` adds `--observations-output PATH` and the
  diagnostics-only `--include-post-reset`, keeps the database in SQLite
  `mode=ro`, keeps `--output` unchanged, and adds an `observations_export` block
  (schema, path, count, eligible, included, flag) to the readiness report. The
  docstring records the local-only/privacy rule.
- Unit tests cover the export shape, eligible filtering, post-reset inclusion,
  stable canonical order, the always-gated flag, window validation, and the
  empty history. Integration tests run the CLI into `tmp_path`, parse the JSON,
  assert the report metadata, and confirm the review-log count is unchanged.
- No `fsrs_exam_optimizer` import outside `infrastructure/exam_optimizer`; the
  CLI imports only the app adapter.

## Not in this slice

- No grade model is produced, loaded, or persisted; no `grade_model` seam.
- No provenance storage fields or migration (the contract is recorded in ADR
  0187 for the post-SLICE-07B slice).
- No UI, API route, or real `source="real"` fit; the optimizer's refusal stands.
- No scheduling or review-path change.

## Verification

- `uv run pytest tests/unit/exam_optimizer tests/integration/exam_optimizer -q`
  passes.
- `uv run ruff check .` and `uv run mypy src` pass.
- The CLI was run against a disposable migrated library: it wrote 3 eligible of
  4 observations, excluded the post-reset row, kept the log count unchanged,
  and the parsed JSON matched the documented schema.
- Documentation additions are indexed by the integrator (`pnpm docs:generate`).
