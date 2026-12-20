---
title: "0273 — Caret Backspace/Delete and Escape in rendered text"
summary: "Backspace and Delete remove the adjacent rendered character from source-mapped text and save in place; Escape deactivates any active caret."
status: "Accepted"
date: "2026-12-19"
---

# 0273 — Caret Backspace/Delete and Escape in rendered text

- **Status:** Accepted
- **Date:** 2026-12-19
- **Related:** ADR 0272 (click caret and symbol insertion), ADR 0271 (selection
  toolbar symbols), ADR 0265 (inline selection formatting), ADR 0274 (simple
  typing, word deletion, and inline undo/redo extends this decision).

## Context

ADR 0272 placed a visible caret on a plain click and limited editing to inserting
a symbol at that point; its decision 4 deferred typing and deleting. Study edits
also need to remove a mistyped or unwanted character, and a visible caret must be
dismissible from the keyboard. This slice adds the first part of that deferred
Level 2 work only — no typing, selected-word replacement, draft/Save-Cancel, or
undo yet.

## Decision

1. **Backspace and Delete act on the rendered character next to the caret.**
   While the caret is active, `Backspace` targets the preceding rendered
   character and `Delete` the following one. `CardMarkdown` derives the raw
   source range from the DOM annotated text nodes (crossing adjacent inline
   wrappers within the same block) rather than deleting a raw source byte
   blindly. Block edges, ignored elements (links, media, code, math, inputs),
   unannotated markup/entities, and cloze brackets/placeholders place no
   deletion; `deleteInlineRange` also rejects ranges touching managed HTML tag
   boundaries. `deleteNoteFieldRange` maps the rendered range to its raw note
   field (verbatim copies or cloze visible runs, whitespace included); Documents
   maps the body directly.
2. **Keyboard scoping and immediate save.** A document-level capture listener
   handles `Backspace`/`Delete` only while a caret is visible, with no modifiers
   and no modal dialog, editable input, menu, or context menu open; the key is
   consumed so the app and browser do not navigate or trigger shortcuts. Each
   deletion reuses the existing note-field (`fields` only, `change_importance:
   false`) or document-body update and in-place refresh. After the refreshed
   content renders, the caret is restored at the adjusted content offset so
   repeated presses keep working; Review reveal state, timer, session, and trail
   position are untouched.
3. **Escape deactivates any active caret.** Pressing `Escape` while the caret is
   visible clears the marker (and drops any pending restore). When a context
   menu/palette is open, the event continues so the menu closes too; otherwise
   it is consumed so review or panel Escape shortcuts do not also fire. Outside
   clicks and selection changes keep clearing the caret as before.
4. **Not included.** Typing, selected-word replacement, draft/Save-Cancel, and
   undo remain deferred (Level 2 remainder and Level 3 full inline typing in the
   roadmap). The bare-caret right-click palette remains symbols-only.

## Consequences

- No backend, OpenAPI, schema, migration, FSRS, or generated-client changes.
- The bare-caret palette stays symbols-only; deletion is a keyboard action on
  the active caret.
- Deleting a character is an immediate saved edit with the same no-undo model
  as existing inline formatting and symbol insertion.
