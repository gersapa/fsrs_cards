---
title: "0188 — App-side personalized grade-model opt-in"
summary: "Add a personalized_model opt-in to plan and comparison requests, select the model in the adapter, persist the flag for replans, and disclose the generic or experimental choice."
status: "Accepted"
date: "2026-11-23"
---

# 0188 — App-side personalized grade-model opt-in

- **Status:** Accepted (2026-11-23)
- **Context:** ADR 0174 (read-only optimizer adapter), ADR 0183 (comparison
  surface), ADR 0187 (calibration observations), optimizer ADR-0039.
- **Decision owner:** project owner.

## Context

`fsrs-exam-optimizer` now exposes `select_grade_model(observations,
personalized_opt_in=False)`. The generic `ProfileGradeModel` is the default; a
real per-user fit is opt-in and reports a conservative sufficiency guardrail.
The app previously had no way to opt in, so every plan and comparison silently
used the generic preset even when the user wanted a personalized fit.

The selection must be visible: the user has to know whether the generic preset
or the experimental personalized model produced the forecast, and why a small
sample is considered experimental.

## Decision

1. `POST /v1/exam-plans`, `POST /v1/exam-plans/from-policy`, and
   `POST /v1/exam-plans/compare` accept `personalized_model: bool = false`.
2. The adapter reads the user's reset-safe review observations once per run and
   calls `select_grade_model(readiness.observations,
   personalized_opt_in=flag)`.
3. The selected `GradeModelSelection.model` is passed as `grade_model` to
   `optimize_schedule`, `compare_policies`, and the rolling replan. All four
   compared policies share one model.
4. The response carries `grade_model = selection.to_dict()`: mode, personalized
   flag, model id/version, sufficiency counts and reasons, the calibration
   report, and the warnings. A plan persists that disclosure inside its
   immutable result snapshot; the request payload stores the flag so **Replan**
   and **Rolling replan** reuse it.
5. The Exam planner shows a default-off checkbox. Off displays **Generic preset
   active**; on with a small sample displays **Experimental, small sample** with
   the failed guardrail counts; an impossible fit displays the
   `personalized_model_unavailable` warning. The policy comparison uses the same
   checkbox.
6. No schema migration: the new fields are request fields, a response field, and
   JSON already stored in `exam_plans.result_json` / `request_json`.

## Consequences

- Planning is unchanged by default; the generic preset remains the baseline.
- The optimizer's greedy engine does not currently consume a grade model; the
  Monte Carlo engine, the four-policy comparison, and rolling replan do. The
  disclosure describes the selection the request made, not a guarantee that
  every engine's forecast changes.
- A personalized run costs one review-log read and, when opted in, one in-memory
  fit per request; nothing is persisted as a model artifact.
- The sufficiency thresholds stay owned by the optimizer. The app never lowers
  them or hides the small-sample warning.
- A decision to load a previously exported observations artifact, pool external
  history, or persist model provenance remains open (the optimizer handoff
  note).
