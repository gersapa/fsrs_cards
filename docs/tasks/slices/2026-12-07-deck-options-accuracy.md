---
title: "Deck options accuracy cleanup"
summary: "The deck Options page now labels optimizer waiting separately, blocks partial preset saves, and states the branch-importance and timer scopes precisely."
status: "Delivered"
date: "2026-12-07"
adrs: "—"
---

# Deck options accuracy cleanup

## Objective

DO-10 of the [deck options slice map](../deck-options-slice-map.md): remove misleading
labels and silent failures from the deck Options panel before starting the larger pending
features. Frontend-only; no API, schema, or scheduler change.

## Changes

- **Optimizer label:** a pure `optimizationStatusLabel` helper now distinguishes `due`,
  `insufficient`, and `waiting`, and says “Not optimized yet” when no status row exists.
  Previously `waiting` and a missing row both read “Optimized recently”.
- **Preset save guard:** `savePreset` refuses to start when the preset-options payload has
  not loaded or still belongs to the previously selected preset, so it can no longer save
  the preset fields first and silently skip the options PATCH. The options load effect
  clears the previous payload before each request.
- **Copy:** branch importance now states that the studied deck's own value is ignored,
  cards directly in it use the neutral 5.0, composition needs a single-deck scope with no
  other selector, and weighted sets use the card value alone. Display Order states the
  exact scope rule, and Maximum answer seconds says the Review panel applies the cap.
- `docs/help/decks.md` mirrors the branch-importance rule.
- New `deckOptionsStatus.ts` pure helpers and `tests/deckOptionsStatus.test.ts`.

## Verification

- `pnpm typecheck` in `apps/workbench`.
- `pnpm vitest run tests/deckOptionsStatus.test.ts` — 6 tests pass.
- `pnpm ci:frontend` — typecheck, client tests, 1,445 workbench tests, and build pass.
- `tests/architecture/test_documentation.py` passes after `pnpm docs:generate`.
