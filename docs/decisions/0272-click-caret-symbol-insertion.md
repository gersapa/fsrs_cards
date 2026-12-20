---
title: "0272 — Click caret and symbol insertion in rendered text"
summary: "A plain click in editable rendered card or document text places only a caret; right-clicking the bare caret opens a symbols-only palette that inserts at the mapped source offset."
status: "Accepted"
date: "2026-12-18"
---

# 0272 — Click caret and symbol insertion in rendered text

- **Status:** Accepted
- **Date:** 2026-12-18
- **Related:** ADR 0271 (selection toolbar superscript, subscript, and symbols),
  ADR 0265 (inline selection formatting), ADR 0058 (safe HTML subset), ADR 0273
  (caret Backspace/Delete and Escape), ADR 0274 (simple typing, word deletion,
  and inline undo/redo extends this decision).

## Context

ADR 0271 added the study-symbol grid to the right-click selection menu. Inserting a
symbol at a point still required selecting text first, which replaced that text. Study
edits often need to add one symbol between words without disturbing the surrounding
text — for example placing `↑` before a word.

## Decision

1. **Click caret in editable rendered text.** A plain primary click (no drag, modifier,
   or multi-click) on source-annotated text in an editable `CardMarkdown` — Review live
   card, Review trail peek, and the Documents preview body — resolves the click point
   through `caretPositionFromPoint` / `caretRangeFromPoint` to a raw source offset.
   Clicks on ignored elements (links, media, code, math, inputs), unannotated text
   (entities/escapes), template literals, ambiguous field copies, or cloze placeholders
   and markers place no caret; deck breadcrumbs and other navigation labels have no
   editable source and are out of scope.
2. **Click places a bare caret only.** The click shows a caret marker overlay and no
   menu; it stays until an outside pointerdown, content refresh, selection, or an
   applied insertion. Right-clicking with the bare caret opens a symbols-only palette
   (the shared study-symbol grid, no formatting buttons) anchored below it; text
   selection and the full right-click selection menu are unchanged. Escape or an
   outside click dismisses the palette; inserting one symbol saves, closes it, and
   clears the caret.
3. **Insert-only source edit.** `insertInlineText` inserts literal text at a raw offset
   and rejects offsets inside managed HTML tags. Review maps the rendered caret to its
   owning field through verbatim field copies or the cloze visible-run walk
   (`locateNoteFieldCaret`) and rejects placeholders, boundaries, and ambiguous copies;
   Documents edits the body offset directly. Saves reuse the existing note-field
   (`fields` only, `change_importance: false`) or document-body update and in-place
   refresh path; Review reveal state, timer, session, and trail position are untouched.
4. **No typing yet.** This slice is insert-only; Backspace/Delete and Escape
   were added by ADR 0273. Two follow-up levels are registered in the deferred
   roadmap list: Level 2 basic in-place edits (remaining: replacing a selected
   word, with Markdown safety validation, draft/Save-Cancel, and undo) and
   Level 3 full inline typing on source-faithful plain text (caret movement,
   selection, IME/composition, paste, undo, and review shortcut isolation).

## Consequences

- No backend, OpenAPI, schema, migration, FSRS, or generated-client changes.
- Clicking to read text in editable Review/Documents surfaces shows only a caret;
  the symbol palette opens on right-click and has no formatting buttons.
- Full in-place text editing remains intentionally deferred.
