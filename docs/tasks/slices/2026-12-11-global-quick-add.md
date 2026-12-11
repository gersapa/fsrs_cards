---
title: "Global Quick Add with a Review-safe freeze"
summary: "Ctrl/Cmd+Alt+N opens Fast Add from any surface; Review freezes its clock, saves defer refresh, and the same card, answer, selection, scroll, and focus return."
status: "Delivered"
date: "2026-12-11"
adrs: "0256"
schema: ""
---

# Global Quick Add with a Review-safe freeze

## Objective

Make Fast Add the one quick-capture surface. It must open from Review, Browse, Preview,
Import, another modal, and a detached window; let the learner add one or several simple
cards; and return to exactly the same place. Ctrl+A already means select-all, and
Ctrl+Shift+A is reserved by Chrome and Firefox, so the chord is Ctrl/Cmd+Alt+N.

## Decisions

- Ctrl/Cmd+Alt+N is the global chord; Ctrl/Cmd+A and every browser-reserved chord are
  untouched. The resolver rejects AltGr, so it never steals a layout's Ctrl+Alt character.
- The dialog is portaled into the pressed window's body, so a detached Review hosts it. It
  stacks above every modal with a capture z-index and the shared floating-window Escape
  stack; only the topmost overlay closes. The rest of the document (and the main window
  when a popout hosts it) is inert.
- Review keeps a ref-counted overlay hold. The first open freezes the card clock; the last
  close restores it with the overlay interval removed. All auto-advance, auto-reveal,
  rating-key, and navigation guards treat the hold like Quick Find.
- `note.saved`, `cards.changed`, and `media.changed` are buffered while the window is open
  and released on close: each saved note keeps its own `note.saved` id, while the card and
  media refreshes are coalesced. The released `cards.changed` is marked
  `{ source: "capture" }`; Review ignores it so the visible card keeps its side, typed
  answer, selection, and scroll. Browse refreshes once after close and preserves logical
  selection and scroll; Review refreshes on the next grade.
- No backend, OpenAPI, schema, or migration change. Notes still go through `POST /v1/notes`.

## Changes

- `shell/fastAdd/installFastAddShortcut.ts`: the pure chord resolver and per-window
  installer.
- `shell/fastAdd/FastAddDialog.tsx` and `.module.css`: portal target, owner-document focus
  and trap, top-layer z-index, inert background, Escape stack, imperative question focus.
- `shell/Workbench.tsx`: open/close lifecycle, target window, Review overlay events, held
  event bus, popout installer and unload handling, render props.
- `shell/events.ts`: `review.overlayOpened` / `overlayClosed`, the `ReviewOverlay` type, the
  optional `cards.changed` source, and `WorkbenchEventEmitter`.
- `shell/heldEvents.ts`: the buffering and coalescing wrapper.
- `shell/floatingWindowStack.ts` and `FloatingWindow.tsx`: the shared document stack.
- `panels/review/ReviewPanel.tsx`: the ref-counted overlay hold and capture-refresh ignore.
- `shell/ActivityBar.tsx`, `panels/settings/keyboardShortcuts.ts`, `styles/tokens.css`.
- Tests `tests/fastAddShortcut.test.ts`, `tests/fastAddEventHold.test.ts`,
  `e2e/fast-add-overlay.spec.ts`, and the updated shortcut/keyboard expectations.
- Help pages `fast-add.md` and `keyboard-shortcuts.md`, architecture
  `workbench-shell.md` and `workbench-session.md`, `testing.md`, ADR 0256, the roadmap
  bullet, and this record.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/fastAddShortcut.test.ts
  tests/fastAddEventHold.test.ts tests/keyboardShortcuts.test.ts` passes (12 tests).
- `pnpm --filter @fsrs-cards/workbench test` passes (190 files, 1684 tests).
- `pnpm --filter @fsrs-cards/workbench typecheck` passes.
- `e2e/fast-add.spec.ts` passes (23 tests) and `e2e/fast-add-overlay.spec.ts` passes
  (6 tests: Review, Browse, modal stacking, a focused text field, Import, and a detached
  Review window).
- `e2e/quick-find.spec.ts` passes (8 tests), confirming the shared overlay hold did not
  regress Quick Find.
- `e2e/review-shortcuts.spec.ts` passes 20/20. The "editing a card keeps the earlier-card
  trail" case had been asserting the removed `review-history-position` test id; it now uses
  the footer's `review-history-open` counter, which is the current contract.
- `pnpm ci:frontend` passes (client typecheck/tests, workbench typecheck, 190 test files /
  1684 tests, and the production build).
- `uv run pytest tests/architecture/test_documentation.py -q` passes, and
  `pnpm docs:generate` / `pnpm docs:check` report the documentation is current.
