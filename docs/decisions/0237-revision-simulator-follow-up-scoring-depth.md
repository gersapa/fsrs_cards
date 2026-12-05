---
title: "0237 — Revision Simulator follow-up scoring depth"
summary: "A 0–2 option makes adaptive Revision Simulator scoring branch follow-up attempts instead of assuming one Good; default 0 is unchanged, with no schema or API change."
status: "Accepted"
date: "2026-12-04"
---

# 0237 — Revision Simulator follow-up scoring depth

- **Status:** Accepted
- **Date:** 2026-12-04
- **Related:** ADR 0225 (profile and synthetic sources), ADR 0215 (Revision Simulator
  replaces the exam planner), ADR 0232 (Forward assumes regular study), ADR 0233 (one
  shared study-before-revision choice)

## Context

The Revision Simulator scores adaptive revision plans by simulating each scheduled
attempt. When it estimates the gain from an attempt, it also has to assume what happens to
the card afterwards. Today that follow-up is a deterministic Good, which is cheap but
optimistic and hides how different grades would change the plan's value.

The revision-planner library already accepts `Options.follow_up_depth`. The Simulator
exposes it as an integer option so a learner can trade speed for a more accurate gain
estimate without any library change.

## Decision

1. Add `follow_up_depth`, an integer from 0 to 2 with default 0, to the scenario and
   saved-default model, and pass it to the library's `Options.follow_up_depth`.
2. Depth 0 keeps today's behavior: a deterministic Good continuation. Depth 1 and 2
   branch follow-up attempts over the grade distribution for one or two levels.
3. Apply the option to adaptive scoring only: the Forward optimized strategies
   (`fsrs_plus_optimized` and `fully_optimized`) and every Backward run. No-revision and
   regular-FSRS policies ignore it.
4. Keep legacy saved defaults and requests working: `LEGACY_DEFAULTS` supplies 0 when the
   key is absent, so an old payload normalizes to 0. Do not bump
   `SAVED_DEFAULT_SCHEMA_VERSION`.
5. Do not change the database, OpenAPI schema, generated client, or sibling library. The
   request and result payloads stay untyped, so only the scenario and form models change.

## Consequences

- Depth 0 is bit-identical to the previous behavior, so existing runs and saved defaults
  are unaffected.
- Depth 2 costs roughly 13× the engine calls of depth 0 in the library probe. The quality
  improvement is plausible but not yet validated against an independent oracle.
- The library needs its own handoff: independent depth goldens, a depth-aware relearning
  comparison, memoized distributions, and a published wheel before a non-editable app
  install can consume the option. Details are in the slice record.

## Related

- ADR 0225 — Revision Simulator profile and synthetic sources
- ADR 0215 — Revision Simulator replaces the exam planner
- ADR 0232 — Forward planning assumes regular study
- ADR 0233 — One shared study-before-revision choice
