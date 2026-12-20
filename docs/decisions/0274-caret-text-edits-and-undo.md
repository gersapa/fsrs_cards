---
title: "0274 — Caret simple text edits, word deletion, and inline undo/redo"
summary: "Simple typing, word deletion, and in-memory multi-step undo/redo for all inline Review and Documents edits, with optimistic coalesced saves."
status: "Accepted"
date: "2026-12-19"
---

# 0274 — Caret simple text edits, word deletion, and inline undo/redo

- **Status:** Accepted
- **Date:** 2026-12-19
- **Related:** ADR 0272 (click caret and symbol insertion), ADR 0273 (caret
  Backspace/Delete and Escape), ADR 0265 (inline selection formatting), ADR 0271
  (selection toolbar superscript, subscript, and symbols).

## Context

ADR 0272 and ADR 0273 gave rendered-text carets symbol insertion, single-character
deletion, and Escape, but every edit still saved independently and basic text
editing was missing. Typing a space, fixing a letter, deleting a word, and undoing
a mistake are needed without turning rendered Markdown into a `contentEditable`
surface. Rapid typing must display immediately and must not trigger Review's
letter/rating/Space shortcuts.

## Decision

1. **Simple printable typing at the active caret.** While a caret is active, a
   single printable key (`event.key.length === 1`, including Space and shifted
   characters, with no Ctrl/Meta/Alt and not composing) inserts that character at
   the caret and advances it. Enter/multiline, IME composition, paste, and editing
   over a text selection remain deferred; selections keep the formatting menu.
   The document-capture listener consumes the key before review shortcuts run, so
   typing letters or Space never edits the note, reveals the card, grades, or
   opens another shortcut. The bare-caret palette stays symbols-only.
2. **Adjacent word deletion.** `Ctrl/Cmd+Backspace` and `Ctrl/Cmd+Delete` delete
   the adjacent rendered word plus skipped whitespace through
   `wordRangeInText` and `resolveInlineCaretWordDeletion`. The range stays inside
   one annotated text node; crossing a wrapper, unannotated entity, ignored
   element, or block edge is a safe no-op. Character `Backspace`/`Delete` and
   `Escape` keep ADR 0273 behavior.
3. **Optimistic drafts with coalesced saves.** Each surface applies inline edits
   to an optimistic raw field/body and rendered draft synchronously; `CardMarkdown`
   keeps a local optimistic source draft so typing is immediate while a surface
   save is pending. Review and Documents coalesce mutations through one serialized
   persistence loop (latest field snapshot or document body), keep the existing
   `updateNote` (`fields` only, `change_importance: false`) / `updateDocument`
   (`body` only) endpoints, refresh card/trail content after the queue drains, and
   roll back to the last confirmed value with the existing error UI on failure.
   Review reveal state, timer, session, and trail position are untouched.
4. **Undo/redo for all inline edits.** `InlineEditHistory` (in-memory per card or
   document in the panel mount, cleared on target change/unmount, never persisted)
   records every inline mutation: caret typing, Backspace/Delete, word deletion,
   symbol insertion, and right-click selection formatting/replacement. Entries
   carry raw before/after values, rendered content before/after, and caret anchors;
   consecutive typing or single-character deletion within a short window groups
   into one step, while word edits, symbol insertion, and formatting/replacement
   stay individual. `Ctrl/Cmd+Z` undoes and `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y`
   redoes while the caret is active; a new edit clears the redo tail. Undo/redo
   restores the optimistic draft and caret immediately and saves through the same
   coalesced loop. Undo/redo with no active caret is left to the rest of the app.
5. **No new storage or API.** No backend, OpenAPI, schema, migration, FSRS, or
   generated-client changes; history and optimistic drafts are frontend-only.

## Consequences

- Typing and simple deletion/undo feel immediate and do not depend on one HTTP
  round trip per keystroke.
- Undo history is session-local by design; reloading or switching targets loses it.
- Draft/Save-Cancel, selection replacement, IME/paste, and Level 3 full inline
  typing on source-faithful plain text remain deferred roadmap follow-ups.
