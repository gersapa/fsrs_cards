---
title: "0187 — Calibration observations export"
summary: "Write a local-only, read-only exam calibration observations artifact (schema 1) from reset-safe review history, defer the grade_model seam, and record the future provenance contract."
status: "Accepted"
date: "2026-11-23"
---

# 0187 — Calibration observations export

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0180 (reset-safe review sequences), ADR 0184 (read-only
  calibration readiness), and the optimizer's ADR-0019 (generic uncalibrated
  fallback) with its SLICE-07A/SLICE-07B decision.

## Context

ADR 0184 added a read-only readiness report and an in-memory observation
builder, but nothing portable existed between the app and a future per-user fit.
The optimizer already owns the neutral `ReviewObservation` contract, the
canonical `sort_observations` order, and reset-episode segmentation. The app
therefore only needs a stable, serializable artifact: the optimizer cannot yet
consume one because `fit_grade_model(source="real")` stays refused until its
SLICE-07B decision, and no model loader or producer seam exists on either side.

## Decision

- **Export artifact.** `observations_export_payload` in
  `infrastructure/exam_optimizer/observations.py` builds a JSON-serializable
  dict with schema `exam_calibration_observations/1`. It carries `source:
  "real"`, `personalized: false`, the user id, the optional read window, the
  included and eligible/total counts, the excluded post-reset count, the
  per-observation DTOs (`ReviewObservation.to_dict()`), the reset boundaries,
  the minimum-data check (default 50), the `real_fitting` gate statement, and
  the warnings. It writes nothing and fits no model.
- **Eligible by default.** `eligible_observations` flattens only episodes where
  `starts_at_reset` is false and re-applies the library's canonical order, so
  the artifact is deterministic. Post-reset rows are included only when
  `include_post_reset=True`, which is diagnostics-only and never fit input
  (ADR 0180/F-10).
- **CLI.** `scripts/calibrate_exam_model.py --observations-output PATH` writes
  the artifact with the database still opened read-only (SQLite `mode=ro`), adds
  a compact `observations_export` block (schema, path, count, eligible,
  included, post-reset flag) to the readiness report, and keeps `--output`
  behaving as before. The artifact is local-only: it holds per-review detail for
  one user and must not be uploaded or copied into a shared backup without an
  explicit request.
- **The `grade_model` seam is deliberately deferred.** There is no producer or
  loader, no model artifact, no persisted snapshot field, and no migration. The
  optimizer still refuses `source="real"`, so the app must not bypass it or
  present this artifact as a personalized model. Adding a seam now would invent
  a contract before the optimizer's SLICE-07B defines the fitting gate.
- **Future provenance contract.** After SLICE-07B the app will consume a fitted
  grade model and must stamp, at minimum: `model_id`, `model_version`,
  `source`, `artifact_hash`, the calibration label, and `personalized`. Those
  fields come from the optimizer's `CalibrationReport`/`FittedGradeModel`
  contracts. The app will add the corresponding storage fields and a migration
  in that slice; this ADR only fixes the intent so the export and the eventual
  loader stay compatible.

## Consequences

- The library can produce a reproducible, versioned input for a future fit
  today, without waiting for the optimizer gate.
- The artifact is honest: it labels the data real, claims no personalization,
  and repeats the gate statement in both the payload and the warnings.
- The deferred seam keeps the sibling read-only and avoids a speculative
  contract; the provenance list is the checklist for the post-SLICE-07B slice.
- No scheduling, review-path, storage, API, or schema behavior changes.
