---
title: "Profile list sort order"
summary: "The Profiles window and picker keep the current profile first and sort the rest case-insensitively A–Z, ignoring last-used time."
status: "Delivered"
date: "2026-11-20"
---

# Profile list sort order

## Outcome

- `sortProfiles` in `apps/workbench/src/shell/profile/profileModel.ts` now orders the
  active profile first, then all others by name using `localeCompare` with
  `sensitivity: "base"` and `numeric: true`, with the profile id as a deterministic
  tie-break.
- Last-used time is still shown as metadata but no longer changes the order, so the list
  does not reshuffle after every switch.
- Both the floating Profiles window and the full-screen/modal picker use the same
  ordering.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`:
  **21 passed**, including alphabetical ordering despite conflicting last-used times and
  numeric-aware ordering (`Profile 2` before `Profile 10`).
- `pnpm workbench:typecheck`: passed.
- `pnpm ci:frontend`: passed — 54 client tests, 1,075 workbench tests, client/workbench
  typechecks, and the production build.
- `pnpm docs:generate` / `pnpm docs:check`: current.
- `uv run pytest tests/architecture/test_ownership.py -q`: **5 passed**.
- The architecture documentation suite currently has one unrelated failure:
  `docs/help/review.md`'s summary is 208 characters (limit 200). That file belongs to the
  concurrent help-topic workstream; this slice did not touch it. All other documentation
  tests pass, and `pnpm docs:check` is current.

## Notes

- No backend, schema, migration, OpenAPI, or client-contract change.
- No ADR: this is a small presentation refinement.
- Missing-folder profiles stay in their alphabetical position; the existing badge marks
  them.
