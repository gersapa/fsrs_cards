---
title: "0215 — Replace the Exam planner with the Revision Simulator"
summary: "The real-library Exam planner, Exam optimized sessions, and their persisted tables are removed; a read-only synthetic Revision Simulator page replaces them."
status: "Accepted"
date: "2026-11-29"
---

# 0215 — Replace the Exam planner with the Revision Simulator

- **Status:** Accepted
- **Date:** 2026-11-29
- **Related:** ADR 0172 (retire exam_revision), ADR 0174 (read-only adapter), ADR 0175
  (exam plan store), ADR 0179 (optimizer sessions), ADR 0181 (cadence and rollover),
  ADR 0195 (live replan).

## Context

`fsrs-exam-optimizer` 0.3.0 replaced its real-snapshot planning surface with a
synthetic revision engine: `RevisionRequest` carries three tier specs, one FSRS preset,
and an exam window; `run_revision_simulation` returns forward strategy forecasts,
sampled card traces, and backward-search candidates as one JSON envelope. It has no
real-card queue, no persisted plan, and no replan-from-progress entry point.

The app's Exam planner was built for the earlier surface. It assembled a real library
snapshot, stored `exam_plans` and `exam_grade_models`, and drove an `Exam optimized`
session through `OptimizerPlanReader`, a live queue replan, and a study-day rollover.
Keeping it beside the new library would mean maintaining two planners with no shared
semantics. Porting it is impossible without a library capability that does not exist.

## Decision

1. Remove the Exam planner page and its backend modules (`exam_planning`,
   `exam_compare`, `infrastructure/exam_planning`) and the old adapter files. The only
   `fsrs_exam_optimizer` import path remains `infrastructure/exam_optimizer/`, now a
   revision adapter and a job-process target.
2. Remove `Exam optimized` Study Mode, the attempt budget, live replan, rollover, the
   optimizer settings sections, and the review-time optimizer check. Normal, weighted,
   filtered, and ahead paths are unchanged.
3. Add the Revision Simulator page. Jobs are in memory, one active job per user, run in a
   dedicated child process with 1, 4, or 8 workers, and are never persisted. The desktop
   build uses a plain subprocess and one worker because frozen Windows `multiprocessing`
   spawn hangs during interpreter initialization; the source/server build uses `-m` with
   the full worker range. The page starts from the profile's default preset, timezone, and
   day-start hour, falling back to the library's generic FSRS-6 preset.
4. Migration `0065_retire_exam_planner` deletes optimizer sessions and their items, drops
   `exam_grade_models` and `exam_plans`, and bumps the schema to 63. Review logs are
   append-only FSRS history and remain. The widened session checks from 0052 stay for read
   compatibility; no code path creates those rows.
5. Results and settings are exported and imported as profile-local JSON. The page labels
   its forecasts as simulated and its inputs as synthetic; it is not a study plan and
   makes no policy-superiority claim.
6. The in-memory registry assumes one API process (the desktop sidecar). A multi-worker
   hosted deployment needs one API worker or a later database-backed job table.

## Consequences

- Users lose the advisory real-library plan, comparison, calibration-import, and
  Exam optimized queue. The synthetic simulator keeps the tier/protection exploration but
  does not schedule real cards.
- `library_meta.schema_version` moves 62 → 63. Downgrade recreates empty planner tables;
  deleted plan and optimizer-session rows are not restored.
- `fsrs-exam-optimizer` must be pinned at 0.3.0. Its nested request/result JSON schemas are
  currently weak, so the workbench keeps a typed request builder and validates the exact
  payload on the backend.
- The desktop build offers one worker only. Its frozen executable cannot use
  `multiprocessing` spawn; a later PyInstaller/Python fix can restore the full range.

## Files

- `apps/api/src/fsrs_cards_api/modules/revision_simulator/`,
  `apps/api/src/fsrs_cards_api/infrastructure/{exam_optimizer,revision_simulator}/`,
  `apps/api/migrations/versions/0065_retire_exam_planner.py`.
- `apps/workbench/src/panels/revisionSimulator/`, `docs/help/revision-simulator.md`.
