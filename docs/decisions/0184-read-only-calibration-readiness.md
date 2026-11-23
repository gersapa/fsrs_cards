---
title: "0184 — Read-only calibration readiness report"
summary: "Build reset-safe review observations from the library and write a read-only calibration readiness report; real fitting stays gated by the optimizer's SLICE-07B decision."
status: "Accepted"
date: "2026-11-23"
---

# 0184 — Read-only calibration readiness report

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0180 (reset-safe review sequences), and the optimizer's ADR-0019
  (generic uncalibrated fallback; per-user fitting deferred) with SLICE-07A/SLICE-07B

## Context

The optimizer ships a synthetic calibration pipeline and reset-episode helpers, but
`fit_grade_model(source="real")` is refused until the optimizer's SLICE-07B decision. The app
now has reset-safe review history (ADR 0180) but has no read-only way to build observations
from its review logs, measure whether the data is sufficient, or validate the pipeline on real
data shapes.

## Decision

- **Observation builder.** A new
  `infrastructure/exam_optimizer/observations.py` reads `review_logs` for one user, maps them
  to the optimizer's `ReviewObservation`, orders them with the library's canonical
  `sort_observations`, and segments them with `split_reset_episodes`. It returns observations,
  episodes, reset-boundary counts, and warnings; it never writes.
- **Readiness report.** A new `apps/api/scripts/calibrate_exam_model.py` prints or writes a
  JSON report with: total observations, per-episode counts, reset boundaries, excluded
  post-reset observations, rating/state distributions, and whether the configured minimum
  (default 50) is met. It labels the source `real` and states that real fitting is gated by
  the optimizer's SLICE-07B decision.
- **Synthetic pipeline check only.** On an explicit synthetic fixture the script may call
  `calibrate_grade_model(source="synthetic")` to prove the pipeline and report the held-out
  metrics. It must not call `source="real"`, bypass the library refusal, or label a real-data
  report as a personalized model.
- **No storage, API, or schema change.** No per-user model is persisted, no snapshot field is
  added, and the review path is untouched. Wiring a fitted model into planning remains a later
  slice after the optimizer accepts real fitting.

## Consequences

- The app can tell whether a library has enough reset-safe history for a future fit, instead of
  discovering it during a failed run.
- The report is honest about the current gate: it is readiness evidence, not a personalized
  model, and the summary says so.
- The observation builder is the reusable input for a future per-user model and for richer
  calibration reports; it has no effect on scheduling until a later ADR wires it in.
- The optimizer sibling remains read-only; the app does not modify or vendor it.
