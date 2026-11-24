---
title: "Calibration readiness report"
summary: "Build reset-safe observations from review logs and write a read-only readiness report; real fitting stays gated on the optimizer's SLICE-07B decision."
status: "Delivered"
date: "2026-11-23"
adrs: "0184"
---

# Calibration readiness report

## Objective

Make the library's review history reusable for a future personalized grade model without
pretending the optimizer supports real fitting yet.

## Changes

- New `infrastructure/exam_optimizer/observations.py` reads `review_logs` in the app's
  canonical order, maps every `ReviewObservation` field, then uses the optimizer's
  `sort_observations` and `split_reset_episodes`. It returns observations, episodes, reset
  boundaries, post-reset exclusions, rating/state distributions, warnings, and a minimum-data
  check. It never writes.
- New `apps/api/scripts/calibrate_exam_model.py` opens the library read-only, writes a JSON
  readiness report, refuses in-memory SQLite, and labels the real-fitting gate. It never calls
  `fit_grade_model`/`calibrate_grade_model` with `source="real"`; an explicit synthetic
  fixture may validate the pipeline.
- Warnings flag reset boundaries, changed parameter hashes, timezones, and day-start hours.
- Tests cover counts, episode segmentation, reset boundaries, post-reset exclusion,
  distributions, duplicate ids, row mapping, thin data, naive windows, and the synthetic
  pipeline.

## Not in this slice

- No per-user model fitting or storage; real fitting remains gated on optimizer SLICE-07B.
- No API, UI, schema, or scheduling change; no snapshot field is added.
- The optimizer sibling remains read-only.

## Verification

- `tests/integration/exam_optimizer` and `tests/unit/exam_optimizer` pass (21); ruff and mypy
  clean; import-boundary tests pass.
- A CLI smoke on a migrated SQLite library with a reset episode produced a correct readiness
  report; the synthetic fixture validated the pipeline.
- Full `pnpm ci:backend` 1296 passed / 7 skipped; `pnpm ci:frontend` passes.
