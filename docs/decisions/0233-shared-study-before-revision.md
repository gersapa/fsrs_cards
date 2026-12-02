---
title: "0233 — One shared study-before-revision choice for Forward and Backward"
summary: "A single Before revision option (No study or Regular FSRS at the cap) governs both directions; Regular FSRS stays the default."
status: "Accepted"
date: "2026-12-02"
---

# 0233 — One shared study-before-revision choice for Forward and Backward

- **Status:** Accepted
- **Date:** 2026-12-02
- **Related:** ADR 0232 (Forward assumes regular study), ADR 0225 (profile and
  synthetic sources), ADR 0227 (Tier C protection home)

## Context

ADR 0232 removed the Forward/Backward mismatch by making profile Forward replay
regular FSRS to the revision start. That fixed the comparison but hardcoded the
assumption and rejected a toggle. The user wants the older **No study /
Regular FSRS** choice back, placed in the shared **Planner and new cards**
section, and wants both directions to use the same value so a Forward run and a
Backward search answer the same question.

The current code is inconsistent: Forward hardcodes `regular_fsrs`; Backward
workload/intake hardcode it for profile; Backward start/frontier force it for
profile and otherwise read a nested `reverse.pre_revision` defaulting to
`no_study`.

## Decision

1. **One canonical setting.** Add top-level `pre_revision` with values
   `"regular_fsrs"` (default) and `"no_study"`. The daily cap is always the
   existing **Attempts per day** field; `null` means uncapped.
2. **One shared control.** Put **Study before revision starts** in **Planner and
   new cards**, next to **New cards per day for regular FSRS**, and remove the
   Backward-only control.
3. **Same semantics in both directions.** Forward projects the
   observation-to-start gap only for `regular_fsrs`. Backward workload, intake,
   start, and frontier pass the same strategy and cap to
   `planner_at_revision_start` / `find_revision_start`. `no_study` leaves the
   snapshot untouched.
4. **Scope limits.** Profile mode is the only mode with an observation-to-start
   gap. Synthetic Forward starts at the revision window, so the option has no
   Forward effect there; synthetic Backward start/frontier can still use it.
5. **Catch-up is fixed.** Catch-up always replays regular FSRS on elapsed days;
   the library has no pre-revision parameter. The option is disabled with a hint
   for that goal.
6. **Legacy compatibility.** If the top-level key is absent, fold a valid old
   `reverse.pre_revision` into it; the top-level value wins and the nested key is
   dropped. Invalid legacy values are ignored; an invalid explicit top-level
   value is rejected. Absent values default to `regular_fsrs`. No saved-default
   schema bump.
7. **Transparent result.** Both directions return a
   `pre_revision_assumption` object with `requested`, `effective`, `status`,
   `applied`, dates, cap, new-card rate, and a note. The legacy forward
   `pre_revision` projection object remains for compatibility.
8. **Cache correctness.** The choice is part of the base simulation cache key;
   the forward recall-projection key also includes the cap.

No sibling-library, schema, migration, OpenAPI, or generated-client change.

## Why

- **Comparability.** Forward and Backward now share one starting state for a
  given cap, so a lower Backward minimum and a higher Forward cap no longer
  reflect hidden state differences.
- **The user's question.** “What if I stop studying until revision starts?” is a
  legitimate comparison; it must be selectable rather than silently assumed.
- **Predictable default.** Regular FSRS matches ADR 0232 and the realistic
  premise, while No study remains available for the alternative.
- **One source of truth.** A top-level key removes the direction-specific
  force/default paths and the duplicate control.
- **Adapter-only.** The library already supports `pre_revision`; the app needs
  only normalization, selection, result reporting, and cache-key changes.

## Alternatives considered

- **Keep the hardcoded regular assumption.** Rejected: it removes the
  comparison the user wants.
- **Keep two controls.** Rejected: they can disagree and make Forward and
  Backward incomparable.
- **Default to No study.** Rejected: it would silently change the current
  profile Forward behavior and the recent ADR 0232 decision.
- **Apply the choice to catch-up.** Out of scope: catch-up is a historical
  replay, not a pre-revision projection, and the library has no parameter for
  it.
- **Change the synthetic snapshot to start at the observation date.** Rejected:
  it would change FSRS2000 parity more broadly than this request needs.

## Consequences

- Profile Forward and Backward workload/intake keep regular FSRS as the default;
  selecting No study restores the pre-ADR-0232 forward behavior.
- Synthetic Backward start/frontier now default to regular FSRS instead of
  no_study; synthetic Forward is unchanged because it has no gap.
- Old saved defaults, drafts, and imports with only `reverse.pre_revision` still
  work and are folded to the shared key; the nested key is no longer emitted.
- Catch-up results explicitly report `catch_up_fixed` and regular FSRS even when
  No study is selected elsewhere.
- The result document grows an additive assumption object; old exported results
  still render through the legacy forward `pre_revision` fallback.
- A no-study request and a regular request with the same cap can no longer share
  a projection or candidate cache entry.

## References

- Implementation: `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  (`config.py`, `defaults.py`, `runner.py`, `revision_simulator.json`).
- UI and model: `apps/workbench/src/panels/revisionSimulator/`.
- Tests: `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`,
  `apps/workbench/e2e/revision-simulator.spec.ts`.
- Help: `docs/help/revision-simulator.md`.
- Library: `revision_planner.search.planner_at_revision_start`,
  `find_revision_start`, `_snapshot_at_revision_start`.
