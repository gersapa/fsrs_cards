---
title: "0232 — Forward Planning assumes regular study before the revision window"
summary: "Profile-mode Forward Planning replays regular FSRS from today to the revision start, matching Backward's starting state instead of assuming no study."
status: "Accepted"
date: "2026-12-02"
---

# 0232 — Forward Planning assumes regular study before the revision window

- **Status:** Accepted
- **Date:** 2026-12-02
- **Related:** ADR 0225 (profile and synthetic sources), ADR 0227 (Tier C protection
  home), ADR 0174 (read-only optimizer adapter)
- **Superseded in part:** ADR 0233 makes the before-revision assumption selectable and
  shared with Backward; the rest of this decision stands.

## Context

Forward Planning took the profile snapshot as it was at the observation date and planned
the revision window from it. When the revision start was later than the snapshot, the
planner left the cards untouched between the two dates. The result therefore answered
"what if I stop studying until revision starts?", not "what if I keep studying normally
until revision starts?".

That assumption was invisible and easy to misread. A run at cap 20 failed Forward while
Backward passed at cap 16. The difference was not the cap: Backward had replayed regular
FSRS to the revision start, while Forward still held the 19-day-old state. In that
snapshot the single Tier B card had a stability of about 0.012 days, so it could not reach
its 85% floor at any cap through 40; after the Backward replay it reached 0.86 and passed.
A revision simulator should not assume the user stops studying before the revision window.

## Decision

1. In profile mode, Forward Planning projects regular FSRS from the observation date to
   the revision start when the start is later:
   `planner_at_revision_start(planner, start_day, pre_revision="regular_fsrs", pre_revision_daily_cap=config["cap"])`.
   The projected planner is used for the starting-recall display, the no-revision-study
   projection, the policy search, and every strategy.
2. The replay uses the same daily attempt cap and regular new-card rate as the Backward
   profile projection. For a given cap, Forward and Backward now share one starting state.
3. The forward result records the assumption in top-level `pre_revision` and under
   `effective_inputs.study.pre_revision` (`strategy`, `from`, `to`, `daily_attempt_cap`,
   `new_cards_per_day`). The pane states the assumption and labels the projection
   "With no revision study".
4. Synthetic mode is unchanged: its snapshot is created at the revision start, so there
   is no gap to replay.
5. If the revision start is not an eligible study day, the projection is skipped rather
   than failing the run; the current snapshot is used. This keeps the existing forward
   behavior for that edge case and avoids a new failure mode.
6. No library, schema, migration, OpenAPI, or saved-default change. The request and result
   payloads remain untyped dictionaries.

## Why

- **Matching directions.** Backward already projects regular FSRS to the revision start.
  Forward must use the same starting state or the two directions answer different
  questions.
- **Realistic premise.** A revision plan starts after weeks or months of normal study. A
  frozen snapshot silently assumes the opposite and can make a feasible plan look
  impossible.
- **Visible assumption.** The result and the pane state the replay dates, cap, and
  new-card rate, so the projection is no longer hidden.
- **Adapter-only change.** The library already exposes
  `planner_at_revision_start(..., pre_revision="regular_fsrs")`; the app needed no sibling
  change, release, or schema change.
- **No new input.** The existing **Attempts per day** cap is the declared daily load and
  is already the Backward projection cap. Adding a second pre-revision workload field
  would duplicate it without a product request.

## Alternatives considered

- **Keep the frozen forward snapshot.** Rejected: it answers a question users do not ask
  and made the Forward/Backward comparison misleading.
- **Add a toggle for "assume regular study".** Rejected: the requested behavior is the
  simulator's default; a second mode adds a control without a use case.
- **Add a separate pre-revision daily cap.** Deferred: no current input or product need;
  the existing cap already defines the declared daily load.
- **Project synthetic collections too.** Rejected as unnecessary: the synthetic snapshot
  is built at the revision start, so there is no observation-to-start gap.
- **Reconstruct real historical study from review logs.** Out of scope under ADR 0225;
  the projection is an explicit regular-FSRS assumption, not a history replay.

## Consequences

- Profile-mode Forward results change whenever the revision start is after the snapshot.
  The reported 1,257-card run at cap 20 now passes the **Fully Optimized** strategy
  (joint success 1, Tier B 0.855, Tier C 130.0 against 128.25); before the change both
  strategies reported joint success 0. **Regular FSRS** still misses that cap because it
  schedules fewer attempts, so strategy choice remains meaningful.
- The entered cap seeds the projection as well as the revision window. Changing the cap
  changes the forward starting state, just as it already did for Backward.
- Each forward profile run performs one extra regular-FSRS replay over the
  observation-to-start gap. The existing planner cache keys on the projected snapshot.
- Forward and Backward are now comparable at the same cap. A Backward minimum still
  depends on the entered cap used for its projection.
- The top-level `no_study_projection` field keeps its name for result compatibility; its
  meaning is "no revision-window study", and the UI and help say so.
- A revision start that is a blackout or otherwise not an eligible study day keeps the
  previous snapshot behavior instead of failing.
- No saved defaults, drafts, imports, or exported requests change shape.

## References

- Implementation: `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/runner.py`
  (`_run_forward`).
- Tests: `apps/api/tests/integration/revision_simulator/test_api.py`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`.
- UI and help: `apps/workbench/src/panels/revisionSimulator/`,
  `docs/help/revision-simulator.md`.
- Library contract: `revision_planner.search.planner_at_revision_start` and
  `_snapshot_at_revision_start`.
