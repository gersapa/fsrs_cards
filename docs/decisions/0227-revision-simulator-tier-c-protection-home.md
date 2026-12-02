---
title: "0227 — Tier C protection derives in the Simulator adapter"
summary: "The Simulator derives Tier C protection from mode, target, and existing C cards; the shared planner keeps an explicit option, with an opt-in auto mode as the future path."
status: "Accepted"
date: "2026-12-02"
---

# 0227 — Tier C protection derives in the Simulator adapter

- **Status:** Accepted
- **Date:** 2026-12-02
- **Related:** ADR 0225 (Simulator on Revision Planner 0.1.0), ADR 0226 (saved defaults),
  ADR 0215 (pre-reset Simulator), ADR 0174 (read-only optimizer adapter)

## Context

The Simulator's **Protect Tier C in both modes** checkbox made `Options.protect_c` a user
choice. The user asked for it to disappear: the protection mode and the Tier C inputs
should decide, with no check/uncheck step.

The agreed product rule is:

| Mode | Tier C target + existing C cards | Tier C protection |
|---|---|---|
| Protect A · weight B/C | present | **on** |
| Protect A + B · maximize C | present | **on** |
| Protect A + B · least work | present | **off, and the target is ignored entirely** |
| any mode | target empty or no existing C cards | **off** |

"Existing" means cards already in study (`tiers[2].size`), not unseen cards. A target of
`0` is a filled target; only `null` is empty.

This ADR records why the rule is implemented in the Simulator adapter rather than in the
shared `revision_planner` library, so a future move can execute the path in **Future move
to the planner** instead of re-running the analysis.

## Decision

1. **The product rule lives in the Simulator adapter**,
   `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/scenario.py`:
   Tier C is protected when the mode is `protect_a` or `protect_ab_maximize_c`, the C
   target is not `None`, and `tiers[2].size > 0`.
2. **Least work ignores Tier C completely.** The adapter passes `c_floor=None` to
   `Options` in `protect_ab`, so C neither reserves attempts nor gates Backward
   pass/fail. The form still displays the entered target.
3. **The library keeps the mechanism.** `Options.protect_c` and `Options.c_floor` remain
   explicit, unchanged options. The library is not modified and its defaults do not
   change.
4. **Profile eligibility uses live counts.** `run_request` applies `_profile_config`
   before `build_scenario`, so the adapter's "has existing cards" test sees the same
   counts the planner will use. Synthetic runs keep the configured collection as the
   authority.
5. **The request field is retired.** `protect_c` is removed from the bundled settings,
   the form, and `buildRequest`. `normalize_config` pops it from old requests, saved
   defaults, drafts, and imported settings without a notice. No saved-default schema
   bump, migration, or OpenAPI change.
6. **No override is kept.** A filled target with existing C cards always protects C in the
   two C-aware modes. Advisory-only and best-effort uses are intentionally out of scope
   for the Simulator.

## Why the rule stays in the adapter

- **Mechanism versus policy.** The library owns what a protected floor *does* (floors,
  discretionary tiers, reverse acceptance, reassessment gating). The Simulator owns what
  *its* modes mean. "Maximize C implies protect C when a target is filled" is a product
  interpretation; a generic planner should not encode it silently.
- **The library is shared.** `revision_planner` is also used by the FSRS2000 Simulator.
  Making auto-protection the library default would change every caller that fills a C
  target, including callers that deliberately use the target as a benchmark.
- **The library API is deliberately explicit.** Revision Planner 0.1.3 documents
  `Options.protect_c=True` as the way to make Tier C a floor and keeps a target alone as
  an advisory benchmark (and a reverse-search acceptance threshold). Auto-on would
  contradict that contract.
- **The adapter is already the single seam.** All request-to-`Options` mapping lives in
  `infrastructure/exam_optimizer/scenario.py`; only that adapter imports
  `revision_planner` (ADR 0174/0225). The mode matrix is not spread through the app.
- **Practical boundary.** The sibling library is read-only from this repository. Moving
  the rule requires a library change, release, and dependency bump; the adapter change
  needed none.
- **Authoritative eligibility.** The library knows the real existing card counts at
  planner construction. In the app, the profile ordering fix makes the request counts
  match those, and synthetic counts are the collection definition. This is sufficient for
  the current product and keeps the library's explicit API intact.

## Alternatives considered

- **Auto-protect as the library default.** Rejected: changes shared behavior, contradicts
  the 0.1.3 explicit-flag contract, and removes advisory/best-effort uses for every
  consumer.
- **Library opt-in tri-state (`auto` / `protect` / `advisory`).** Technically the cleanest
  long-term home, but it needs a library API, tests, release, and pin bump for a rule only
  the Simulator uses today. Recorded below as the future path, not done now.
- **Keep the checkbox.** Rejected by the product request; it also encoded a rule that the
  app can derive, and users had to keep it in sync with the mode by hand.
- **Ignore C in least work but keep it as a Backward threshold.** Rejected: measured on
  the 861-card profile, Forward least work reported joint success 100% while Backward at
  the same cap failed because the C target was still an acceptance threshold. "Off" now
  means off in both directions.

## Consequences

- The Simulator adapter owns the mode matrix. If the library adds or redefines a mode,
  `scenario.py` and its test matrix must be updated in the same slice.
- Existing saved profiles with a filled C target now protect Tier C. On the 861-card
  profile (maximize C, C 95%, existing C cards), Forward at cap 20 changes from joint
  success 100% with C-target 0% to joint success 0% — the honest result once C is a floor.
- Least-work Backward no longer gates on a filled C target; that advisory use no longer
  exists in this mode.
- Protect A now schedules Tier C when it is eligible, although its label stays
  "Protect A · weight B/C". This is the requested rule; the label was not renamed.
- Maximize C turns the C target from an objective into a constraint. An unreachable target
  now fails the plan instead of producing a best-effort maximize-C plan.
- When Tier C is protected, `joint_success_with_c_target` is `None` and the Backward
  summary falls back to `joint_success`, which now includes the C floor.
- Old exported results and drafts that contain `protect_c` are ignored on read; the field
  is not emitted anymore.
- No library, schema, migration, OpenAPI, or saved-default schema change.

### Advisory uses intentionally removed

These are the four uses the old checkbox preserved. They are out of scope by product
decision; if one becomes necessary, implement the opt-in library path below or reintroduce
an explicit control.

1. Use the C target as a benchmark without reserving attempts.
2. See a best-effort maximize-C plan when the target is unreachable.
3. Keep Protect A literally A-only while a C target is filled.
4. Ask Backward whether a non-protecting plan can still meet the C target.

## Future move to the planner

This record is the authority for the rule and its justification. A future move implements
the path below; it does not reopen the product rule unless the user changes it.

This section is an implementation path, not an open product decision. Revisit only if the
trigger conditions apply.

**Triggers.** Another consumer needs the same rule; the library owner wants mode-aware
C protection in the planner; the app matrix drifts from library modes; or the library
introduces a new protection mode.

**Proposed library API (opt-in, backward compatible).**

- `Options.protect_c: bool | None = False`, where `None` means "derive from mode, target,
  and existing cards"; `True`/`False` keep today's explicit behavior.
- Resolution must run where `existing_sizes` is known (planner construction), not in
  `Options.__post_init__`. Store the effective floor/protection on the planner (or on a
  resolved options copy) so scheduling and reverse acceptance use the same values.
- Auto rules: C-aware modes with a target and `existing_sizes[2] > 0` → protect; least
  work → protect off and effective `c_floor=None`; empty C or no target → off.
- Keep explicit `protect_c=True` able to force protection in least work for callers that
  want it; only `None` applies the least-work exception.

**App changes after the release.**

1. Bump the `revision-planner` pin and update the library reference docs.
2. Pass `None` (auto) from `scenario.py` and delete the adapter's mode matrix.
3. Keep the profile-ordering fix (it also keeps discovery and display counts aligned),
   although the resolver would no longer depend on request tier sizes.
4. Move the derivation matrix tests from
   `apps/api/tests/unit/exam_optimizer/test_scenario.py` to the library test suite; keep
   one adapter passthrough test.
5. Decide what `effective_inputs.planner_options` shows: requested `protect_c=None` or the
   resolved boolean. Prefer exposing both if the result is user-facing.
6. Re-run the FSRS2000 Simulator contract tests because the shared default must remain
   `False`.

**Acceptance checks for the move.** The matrix above (all three modes, target present/
absent, C cards present/absent, target 0); least-work Forward and Backward both ignore C;
explicit `protect_c=True/False` still behaves as before; saved defaults and old requests
containing `protect_c` remain accepted by the app; no change for callers that do not pass
`None`.

## References

- Rule and retirement: `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`
  (`scenario.py`, `config.py`, `settings.py`, `runner.py`, `revision_simulator.json`).
- Tests: `apps/api/tests/unit/exam_optimizer/`,
  `apps/api/tests/integration/revision_simulator/`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`.
- UI and help: `apps/workbench/src/panels/revisionSimulator/`,
  `docs/help/revision-simulator.md`.
- Library contract: `revision_planner` `Options` and `SearchPoint.passed`; the sibling
  `docs/API.md` and `docs/APP_HANDOFF.md`.
