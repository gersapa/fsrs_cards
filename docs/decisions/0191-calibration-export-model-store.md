---
title: "0191 — Load calibration exports and store fitted grade models"
summary: "Let the local planner load an exam_calibration_observations/1 export, fit the explicit personalized model in memory, and persist only aggregate model data for reuse by later plans and comparisons."
status: "Accepted"
date: "2026-11-24"
---

# 0191 — Load calibration exports and store fitted grade models

- **Status:** Accepted (2026-11-24)
- **Context:** ADR 0187 (local-only observations export), ADR 0188 (explicit
  opt-in), ADR 0190 (persisted plan provenance), optimizer ADR-0039 and its
  app-consumption handoff.
- **Decision owner:** project owner.

## Context

ADR 0187 writes a local-only `exam_calibration_observations/1` artifact from
the append-only review log, but nothing in the app loaded one back. The planner
could only fit from the live database, and every plan or comparison refit in
memory because no fitted model was stored. The optimizer now exposes
`load_calibration_observations` and `FittedGradeModel.from_dict`, so the app can
validate an export, fit it once, and reuse the aggregate model without touching
the review log again.

The export contains per-review detail for one user. The existing decision keeps
it local-only; this slice must not ship those rows to a hosted backend or
persist them.

## Decision

1. `POST /v1/exam-plans/grade-models` accepts a multipart JSON export, verifies
   the export's `user_id` matches the caller, loads it through the optimizer's
   `load_calibration_observations`, and fits with
   `select_grade_model(..., personalized_opt_in=True)`. The endpoint is
   **local mode only** (`AUTH_MODE=local`); bearer/hosted mode returns 403
   `local_only`.
2. Review rows are read in memory and discarded. The app persists only:
   the fitted model's probabilities/counts (`FittedGradeModel.to_dict()`), the
   selection disclosure, and the loader's content-free export metadata. The
   exported user id, card ids, and per-review rows are never stored or logged.
3. Migration `0054_exam_grade_models` adds `exam_grade_models`: one immutable
   row per fitted model with model id/version, source, label, artifact hash,
   `personalized`, sufficiency counts, the aggregate JSON blobs, and created
   time. A unique `(user_id, artifact_hash)` key makes re-uploading the same
   export reuse the existing row. Schema version becomes 52.
4. `GET /v1/exam-plans/grade-models` and `GET .../{artifact_id}` list metadata
   for the caller. Plans and comparisons accept `grade_model_artifact_id`; the
   service loads the stored aggregate model with `FittedGradeModel.from_dict`
   and passes it to the deterministic comparison, Monte Carlo plan, policy
   evaluation, or rolling replan. The id is stored in the plan's request JSON
   so Replan and Rolling replan reuse it; the raw export is never stored.
5. A stored model takes precedence over the live-history opt-in. The greedy
   engine still ignores grade models, so a greedy request that opted in or used
   a stored model carries `personalized_model_greedy_no_effect`.
6. The planner gains a local-only file picker and stored-model selector. It
   warns that the export's rows are read and discarded and that only aggregate
   probabilities are saved.

## Consequences

- A calibrated model can be produced once and reused; plans no longer refit on
  every request when a stored model is selected.
- Hosted profiles cannot use stored calibrated models, preserving ADR 0187's
  local-only boundary until a privacy decision changes it.
- The stored model is aggregate: it cannot be inverted into individual review
  rows, and it carries the calibration label, source, and artifact hash for
  audit.
- Deleting the library cascades through its user foreign key; plans that
  referenced a stored model keep their own disclosure, but Replan needs the
  stored row and fails with a typed 422 if it is gone.
- Loading an export is idempotent for an identical fit; a changed export with a
  different model hash creates a second row.
