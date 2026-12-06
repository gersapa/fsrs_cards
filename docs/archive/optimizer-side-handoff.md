---
title: "Optimizer-side handoff for real fitting"
summary: "Read-only sibling boundary, the missing license decision, optimizer CI and pin, the real-fitting acceptance checklist, owner decisions, and the app follow-up after SLICE-07B."
status: "Archived"
date: "2026-11-24"
---

# Optimizer-side handoff for real fitting

- **Status:** Delivered (2026-11-24); retained as the original checklist.
- **Boundary update (2026-12-01):** the library is now Revision Planner 0.1.0, distribution
  `revision-planner`, import package `revision_planner` (ADR 0225). Read every
  `fsrs_exam_optimizer` name below as the same read-only sibling under its new package name.
- **Date:** 2026-11-24
- **Archived:** 2026-12-05
- **State as of 2026-11-24:** app `master` `915acdb`, optimizer pin `8ac6ed0`, schema 52; the export is
  consumed through ADR 0191 and stored models are aggregate-only and local-mode.
- **Related:** [ADR 0184](../decisions/0184-read-only-calibration-readiness.md),
  [ADR 0187](../decisions/0187-calibration-observations-export.md), and the
  calibration export slice
  ([record](../tasks/slices/2026-11-23-calibration-export.md)).
- **Owner:** the `fsrs-exam-optimizer` maintainer; the app side is gated on it.
- **Live mode:** the app-side SLICE-11 live/plan-aware queue work is implemented
  ([ADR 0195](../decisions/0195-live-optimizer-replan.md)): an opt-in refresh adopts a fresh
  plan into a running optimizer session without ending it or resetting the budget window. The
  optimizer library remains read-only and needs no change.

## Read-only sibling boundary

- `fsrs-exam-optimizer` is a read-only editable dependency. The app never
  modifies, vendors, or copies its code, and imports `fsrs_exam_optimizer` only
  inside `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`. The
  `calibrate_exam_model.py` CLI imports only the app adapter, never the sibling
  directly.
- The app pin is the audited commit in the `fsrs_exam_optimizer_ref` default of
  `.github/actions/checkout-siblings/action.yml`; see
  [SDLC governance](../SDLC-GOVERNANCE.md) §9.2. Move it only deliberately, with the
  new SHA recorded.
- The app now selects the fallback or a real in-memory fit per request through
  `select_grade_model` (ADR 0188). The exported observations artifact is still
  written but not consumed by a loader, and no model artifact is persisted.

## License file decision

- The optimizer repository has **no `LICENSE` file yet** (its README says so).
  Before any distribution, bundling, or hosted deployment that ships the
  library, the owner must choose and add a license. Until then, treat the
  editable dependency as internal/undistributed and do not copy its code.
- This is an owner action, not an app change; the app only links the package.

## Optimizer CI and pin

- The pull-request **fast gate** runs `ruff`, `mypy`, and the non-performance
  test layers. Performance (`pytest tests/performance -m slow`) and GATE-1B
  (`-m gate1b`) are explicit release checks, not part of the standard gate.
- Any real-fitting work must add its tests to the fast layer (or a clearly
  named marker) so the app's pinned commit exercises them.
- After the change lands, set the `fsrs_exam_optimizer_ref` default in
  `.github/actions/checkout-siblings/action.yml` to the verified SHA, refresh
  `apps/api/uv.lock` if dependency metadata changes, and rerun the app checks
  against the new pin.

## Real fitting acceptance checklist

The optimizer's SLICE-07B should accept the following before the app consumes a
model:

- Accept `source="real"` in `fit_grade_model` and `calibrate_grade_model`
  instead of refusing it, and label the result `personalized_calibration` with
  `personalized=True`.
- Emit real-source warnings (single-user, sample-size limited, not FSRS
  transition calibration) and keep the caller-declared provenance warning.
- Keep the reset-safe rule: drop every post-reset observation by default,
  expose the excluded count, and never train across an episode boundary (F-10).
- Define and test the coverage rules (which `state_before`/step buckets are
  usable) and the minimum-data fallback when a bucket is thin.
- Add tests for the refusal removal, label/personalized flags, reset exclusion,
  thin-bucket fallback, and the report fields the app will stamp.
- Update optimizer ADR-0019 and the SLICE-07B record with the accepted gate.

## Owner decisions still open

- Minimum data: keep the current 50-observation default or ratify a different
  threshold, and how to handle coverage shortfalls (fallback vs refusal).
- Metrics and bins: confirm the held-out log-loss/Brier thresholds and the
  reliability-bin count and aggregation.
- Pooling: decide whether same-user external history may be pooled with real
  history, and how the label and warnings should disclose it.

## App follow-up after the gate

SLICE-07B landed and the pin moved to `8fa55f4`. Delivered in ADR 0188: the
explicit opt-in, the `grade_model` pass-through into planning, and the
selection disclosure in the planner and comparison (model id/version, mode,
sufficiency reasons, calibration report, warnings). The app-consumption
follow-up (ADR 0190) moved the pin to `c6ada86` and added persisted provenance:

1. Done — `apps/api/migrations/versions/0053_exam_plan_grade_model_provenance`
   stamps `model_id`, `model_version`, `source`, `artifact_hash`, calibration
   label, and `personalized` on every activated plan.
2. Done — the adapter flattens those fields into the selection disclosure, so
   plans, comparisons, and the planner notice show the source and label.
3. Done in local mode (ADR 0191) — `POST /v1/exam-plans/grade-models` loads the
   export through `load_calibration_observations`, fits the personalized model,
   and stores only aggregate model data in `exam_grade_models`. The planner
   shows the stored model's label, sample count, and artifact-hash prefix, and
   plans reuse it by id without refitting. Hosted/bearer profiles remain
   refused (`local_only`) per ADR 0187.

The `greedy_v2` amendment (ADR 0193) moved the pin to `cd52c05` (0.2.0); the 0.2.0 release
validation later moved it to `8ac6ed0`. The app
passes the selected model to both engines, removed the old
`personalized_model_greedy_no_effect` warning, and fills
`CardMemoryState.last_rating` from the latest review-log rating for
LEARNING/RELEARNING cards. Historical `greedy_v1` plans and run ids are not
reproducible.
