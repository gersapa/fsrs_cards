---
title: "0190 — Persisted grade-model provenance"
summary: "Stamp the selected grade model's identity, source, artifact hash, calibration label, and opt-in flag on every activated exam plan, and move the optimizer pin to the build containing the export loader."
status: "Accepted"
date: "2026-11-23"
---

# 0190 — Persisted grade-model provenance

- **Status:** Accepted (2026-11-23)
- **Context:** ADR 0187 (calibration observations export), ADR 0188 (app-side
  opt-in), optimizer ADR-0037/0039 and the optimizer's app-consumption handoff.
- **Decision owner:** project owner.

## Context

ADR 0188 added the explicit `personalized_model` opt-in and returned the full
`GradeModelSelection` disclosure on plans and comparisons, but deliberately
stored no schema fields. ADR 0187 fixed the future provenance checklist — model
id, model version, source, artifact hash, calibration label, and
`personalized` — and deferred the storage and migration until the optimizer
accepted the real fit path. The optimizer now provides the fit, the explicit
selection, and the `exam_calibration_observations/1` loader at `820a4e3`, and
the app pin (`8fa55f4`) predates that API.

Without stored provenance, an audit of a saved plan has to parse the result
JSON, and the app cannot identify which model produced a forecast without
re-reading the request-time disclosure. The stale readiness copy also still
claimed the optimizer refuses `source="real"`.

## Decision

1. Migration `0053_exam_plan_grade_model_provenance` adds nullable
   `exam_plans.grade_model_id`, `grade_model_version`, `grade_model_source`,
   `grade_model_artifact_hash`, and `grade_model_label` columns plus a non-null
   `grade_model_personalized` boolean (default false for existing rows). Schema
   version becomes 51; downgrade drops the columns and restores 50.
2. The selection adapter flattens the optimizer's disclosure: the library's
   `to_dict()` plus top-level `source`, `artifact_hash`, and `label`. A fallback
   selection records `source="fallback"`, label `fallback`, and no artifact
   hash; an opted-in fit records the calibration report's `source`
   (`"real"`), `personalized_calibration` label, and model artifact hash.
3. `ExamPlanRecord` and `SqlExamPlanRepository` persist that stamp; the result
   JSON keeps the full disclosure for display and the request JSON keeps the
   flag for Replan and Rolling replan.
4. The comparison section gets its own default-off checkbox, **Use my review
   history to personalize this comparison**, bound to the same planner flag.
   The notice shows the model id/version and, when available, label, source,
   and artifact hash prefix.
5. The readiness/export copy states that personalized fitting is opt-in and
   sample-gated; it no longer claims the optimizer refuses a real fit.
6. `FSRS_EXAM_OPTIMIZER_REF` moves to `c6ada86` (the library containing the
   loader and selection at `820a4e3`).

## Consequences

- A saved plan can be audited from columns alone; the JSON remains the display
  payload.
- Fallback plans are explicit (`source="fallback"`) rather than null-ish, so a
  reader cannot mistake a generic preset for a personalized fit.
- No model artifact is stored or reloaded; fitting remains in memory per
  request, and the optimizer's sufficiency thresholds are unchanged.
- The pin move is audited against `c6ada86`; the editable sibling checkout and
  the repository variable must move together with any future pin.
- ADR 0188's "no schema migration" statement is superseded for this storage
  decision only; its request/response and UI decisions stand.
