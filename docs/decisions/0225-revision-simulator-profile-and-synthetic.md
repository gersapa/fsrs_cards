---
title: "0225 — Revision Simulator on Revision Planner 0.1.0"
summary: "The Simulator returns on revision_planner 0.1.0 with a profile/synthetic switch, future-only profile backward planning, a defaults JSON, and a read-only job."
status: "Accepted"
date: "2026-11-30"
---

# 0225 — Revision Simulator on Revision Planner 0.1.0

- **Status:** Accepted
- **Date:** 2026-11-30
- **Supersedes (in part):** ADR 0223 (the Simulator is no longer a placeholder and the
  stale dependency is replaced)
- **Related:** ADR 0174 (read-only optimizer adapter), ADR 0215 (pre-reset Simulator)

## Context

`fsrs-exam-optimizer` was reset in ADR 0223 and now ships **Revision Planner 0.1.0**
(distribution `revision-planner`, import package `revision_planner`) over `fsrs_core`
0.4.1. The app still declared the old `fsrs-exam-optimizer` distribution and imported
nothing from the new library, so both the Simulator and the dependency were stale.

The user asked for a Simulator with the same functionality and design as the FSRS2000
Simulator, but with one product change: the FSRS2000 collection is always synthetic, while
this app can also simulate the real profile. The Revision Scheduler stays out of scope.

## Decision

1. Rename the dependency to `revision-planner` and regenerate the lockfile, PyInstaller
   spec, deploy staging, and import-boundary guard. `revision_planner` is imported only by
   `infrastructure/exam_optimizer/`.
2. Serve one consolidated defaults document, `revision_simulator.json`: FSRS2000's
   `simulator_settings.json` verbatim plus a `default` block for the assumptions that lived
   in Python (zone, retention, grade model, steps, mock deck weights, tier stability and
   difficulty). The API returns it with the select options and the starting scenario. A
   later slice may add a UI for its min/max/default values.
3. Give the pane one global **data-source switch**. **My profile** reads the active cards,
   decks, presets, and retention chain; **Simulator defaults** uses the shipped FSRS2000
   collection. Each source keeps its own edits. Collection-derived counts and tier
   statistics are read-only in profile mode; calendar and planner fields stay editable.
4. Fall back to the synthetic collection, with a visible notice, when the profile has no
   active cards or no usable preset. The result records the requested and effective source.
5. Profile-mode backward planning is **future-only**. The library cannot rewind card states,
   so start and frontier candidates are limited to `[today, exam)`, and future starts are
   projected with `pre_revision="regular_fsrs"` at the scenario cap. Catch-up is
   reinterpreted as **planned future misses**: the re-plan date and missed dates must be
   today or later. Synthetic mode keeps FSRS2000's full 1–365-day behavior.
6. Profile mode simulates the whole library. Each deck's `branch_importance_tenths / 50`
   is its deck factor; retention resolves card → nearest ancestor deck → preset. A
   deck-subtree picker is a later slice.
7. Run every request in a dedicated child process through
   `/v1/revision-simulations` (`defaults`, `create`, poll). The registry is in-memory, one
   job per user, with a short result TTL; the frozen desktop reuses the hidden
   `--revision-job` entry point.
8. The adapter is read-only. No run writes a card, due date, review log, preset, or
   session. Card Comparison uses the library's private `_evaluate`/`_rollout` hooks, as
   FSRS2000 does, so the coupling stays inside the adapter and the library is pinned.

## Consequences

- The Simulator has full FSRS2000 parity for both sources, including all five backward
  goals, card timelines, progress, and import/export.
- Profile runs reflect the current library snapshot and current presets. Historical
  snapshot reconstruction from `review_logs` (past starts, true historical catch-up) is out
  of scope; provenance labels each run so a changed preset is visible.
- Large collections and policy search still take minutes; the job model and progress are
  mandatory, and results the user wants to keep are exported.
- The Revision Scheduler remains a placeholder.
