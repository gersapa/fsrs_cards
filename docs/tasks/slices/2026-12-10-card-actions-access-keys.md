---
title: "Card actions access keys"
summary: "With the Review Card actions menu open, U, B, and R run Undo grade, Bury card, and Reschedule; each letter is underlined only while its action is available."
status: "Delivered"
date: "2026-12-10"
adrs: "0253"
schema: ""
---

# Card actions access keys

## Objective

**M** opens the Review **Card actions** menu, but each action inside it needed
arrow travel. Desktop menus mark one letter per row so a two-key gesture reaches
the action. This slice adds that for the three most common Card-tab actions —
**U**ndo grade, **B**ury card, and **R**eschedule — without adding any global
letter binding that could fire invisibly.

## Decisions

- The keys exist only while the menu is open and only on the Card tab's main
  view (ADR 0253). Note, Deck, Media, and the Assistant sub-view are unchanged.
- The underline appears only while the action is enabled: Undo needs a grade and
  Reschedule is disabled for new cards. A disabled action shows no letter and
  its key does nothing.
- Delete card gets no key. Review history keeps its existing **Alt+H** hint.
- Activation is the same path as a click: prevent the event, close the menu, and
  run the existing handler.
- The resolver rejects Alt/Ctrl/Meta/Shift, key repeat, IME composition, AltGr,
  and already-handled events. F/P/M/S keep their existing meanings, which is why
  Suspend could not use S.
- No backend, schema, API, or generated-client change.

## Changes

- `panels/review/cardActionsMenuModel.ts`: `CardActionMnemonic`,
  `CARD_ACTION_MNEMONICS`, `cardActionMnemonicAvailability`,
  `resolveCardActionMnemonic`, and `splitMnemonicLabel`.
- `panels/review/CardActionsMenu.tsx`: the `MnemonicLabel` row helper, the
  menu-root keydown, and `aria-keyshortcuts` plus the underlined letter on the
  three buttons.
- `panels/review/CardActionsMenu.module.css`: `.mnemonic`.
- `panels/settings/keyboardShortcuts.ts` and its test: the Card actions catalog
  lists the three menu-scoped keys and keeps the rest as placeholders.
- `tests/cardActionsMenu.test.ts`: letter mapping, rejected modifiers and key
  states, availability, unknown letters, and label splitting.
- `e2e/card-actions.spec.ts`: a keyboard path covering menu-only scope, disabled
  letters, the Note tab, bury, undo, and the removed underline after undo. The
  existing Review history assertion now uses an anchored regex because the row's
  accessible name includes its **Alt+H** hint.
- Help pages `review.md` and `keyboard-shortcuts.md`, ADR 0253, the roadmap
  bullet, and this record.

## Verification

- `pnpm --dir apps/workbench exec vitest run tests/cardActionsMenu.test.ts`
  passes (13 tests).
- `pnpm workbench:typecheck` passes.
- `pnpm workbench:build` passes.
- `pnpm --dir apps/workbench exec playwright test e2e/card-actions.spec.ts`
  passes (2 tests, including the pre-existing menu navigation test).
- Documentation tests and `pnpm docs:check` pass (see the slice handoff).

Not run in this slice: the full `pnpm ci:frontend` and the complete E2E suite;
they run at integration.
