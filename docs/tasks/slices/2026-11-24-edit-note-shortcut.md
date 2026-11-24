---
title: "Edit note shortcut during review"
summary: "Bind E during review to open the current note in the Notes editor, with a rating key set to E taking precedence on the answer side."
status: "Delivered"
date: "2026-11-24"
---

# Edit note shortcut during review

## Objective

Let the reviewer open the current note for editing with **E**, without leaving
the keyboard, and keep the rating keys authoritative on the answer side.

## Changes

- Review handles **E** while its pane is active and a card is shown, emitting
  `note.editRequested` for the current note — the same path as **Edit note** in
  the card actions menu. Overlays, text targets, another pane's focus, a busy
  action, and the summary keep the key.
- On the answer side, if any rating key is configured as E, the rating handler
  keeps the key and the card is rated instead; the note opens only when E is not
  a rating key. During the graded pause E edits, because ratings are inactive.
- The Settings → Keyboard shortcuts model promotes **Edit note** from a
  placeholder to an active binding (E, while reviewing) and updates the Note
  actions section description.
- No backend, schema, API, or scheduler change.

## Not in this slice

- No new rebinding UI; E is fixed and the rating keys stay under Study.
- The Notes editor's own shortcuts are unchanged.
- No shortcut for mark, bury, suspend, copy, change type, or delete note.

## Verification

- `pnpm workbench:typecheck` passes; `tests/keyboardShortcuts.test.ts` asserts
  Edit note is bound to E while Bury note stays a placeholder.
- `e2e/review-shortcuts.spec.ts` passes 5/5: the rating-key bindings and
  Space/Enter, Alt+B burying the current card, **E** opening the current note
  with its front value loaded, a rating key set to E winning on the answer side,
  and the Settings pane listing the active keys and placeholders.
- Documentation regenerated; the documentation test passes.
