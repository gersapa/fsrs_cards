---
title: "Review bury shortcut and the keyboard shortcuts pane"
summary: "Bind Alt+B to bury the current review card and add a Settings → Keyboard shortcuts pane grouping active keys and the unassigned menu actions."
status: "Delivered"
date: "2026-11-24"
---

# Review bury shortcut and the keyboard shortcuts pane

## Objective

Give the reviewer a direct key for burying the card (**Alt+B**) and make the
keyboard surface discoverable: a Settings pane that lists the bindings that work
today and the card, note, deck/media, and assistant menu actions that still have
none, grouped so future bindings can fill their sections.

## Changes

- Review handles **Alt+B** while its pane is active: it buries the current card
  through the same `buryCard` action and skip the card-actions menu uses, then
  advances the queue. Overlays, text targets, another pane's focus, a busy
  action, and the summary keep the key.
- `keyboardShortcuts.ts` is a pure model with `buildKeyboardShortcuts(ratingKeys)`:
  a **During review** section (Show answer, the configured Again/Hard/Good/Easy
  keys, Next card, Alt+B, Escape), then **Card actions**, **Note actions**,
  **Deck and media**, and **Assistant** sections whose entries are `Not assigned`
  placeholders mirroring the card actions menu.
- `KeyboardShortcutsSection` renders the model as a Settings block with a title,
  hint, and a two-column row per action; keys render as `kbd` caps. It is wired
  as a new **Keyboard shortcuts** Settings category after Study, with the
  category nav and scroll-spy updated.
- A new help topic `docs/help/keyboard-shortcuts.md` is routed from the category
  `?`; `help.ts` gains the topic.
- No backend, schema, API, or scheduler change.

## Not in this slice

- Only Alt+B is bound; the menu actions are listed, not assigned.
- No shortcut editor/rebinding UI; rating keys stay under Study → Review
  shortcuts.
- No bindings for Browse, the editor, or global commands in this pane yet.

## Verification

- `pnpm workbench:typecheck` passes; Vitest 140 files / 1229 tests pass,
  including the new `keyboardShortcuts.test.ts`.
- `e2e/review-shortcuts.spec.ts` passes 3/3: the rating-key bindings and
  Space/Enter, Alt+B burying the current card (verified with the card's burial
  endpoint) and advancing the queue, and the Settings pane listing active keys
  and placeholder sections.
- Documentation regenerated; the documentation test passes.
