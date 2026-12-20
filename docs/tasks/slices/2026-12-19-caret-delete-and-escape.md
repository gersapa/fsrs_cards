---
title: "Caret Backspace/Delete and Escape in rendered text"
summary: "Backspace and Delete remove the adjacent rendered character and save in place while the caret is active; Escape deactivates the caret."
status: "Delivered"
date: "2026-12-19"
adrs: "0272, 0273"
schema: ""
---

# Caret Backspace/Delete and Escape in rendered text

## Objective

Let the bare click caret in rendered Review (live card and trail peek) and
Documents preview delete adjacent characters with `Backspace`/`Delete`, keeping
the caret for repeated presses, and let `Escape` dismiss any active caret.

## Decisions

- `noteTypes/inlineFormat.ts`: add `deleteInlineRange` (rejects ranges touching
  managed HTML tags), `locateNoteFieldRange` (verbatim copies and cloze visible
  runs, whitespace allowed), and `deleteNoteFieldRange` for Review field mapping.
- `noteTypes/inlineFormatSelection.ts`: `resolveInlineCaret` keeps the DOM text
  point; add `resolveInlineCaretDeletion` (maps the adjacent rendered character
  through annotated text nodes across inline wrappers, refusing ignored or
  unannotated boundaries) and `resolveInlineCaretAtOffset` (restores the caret
  after refreshed content renders).
- `noteTypes/CardMarkdown.tsx`: caret state tracks content offset, DOM point, and
  rect; a document capture `keydown` listener handles `Backspace`/`Delete` (no
  modifiers, dialogs/inputs/menus ignored) and `Escape` (clears the caret, lets
  an open context menu close, otherwise consumes the key). Deletion saves,
  restores the caret at the adjusted offset, and clears on outside pointerdown.
- `panels/review/ReviewPanel.tsx`: inline edit chain gains a `{ range, deletion:
  true }` request using `deleteNoteFieldRange` for live and trail cards, reusing
  the note update + content/trail refresh. `panels/documents/DocumentsPanel.tsx`:
  caret deletion saves only the document body through `deleteInlineRange`.
- `docs/decisions/0273-caret-backspace-delete-escape.md`; the bare-caret palette
  remains symbols-only. Level 2's remaining items (selected-word replacement,
  draft/Save-Cancel, undo) and Level 3 full inline typing stay deferred.
- No backend, OpenAPI, schema, migration, FSRS, or generated-client changes.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/inlineFormat.test.ts tests/selectionFormatMenu.test.ts` — 2 files, 42 tests passed.
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/inline-formatting.spec.ts --workers=1 --project=chromium` — 11 passed, including Review and Documents preview repeated Backspace/Delete and Escape caret dismissal.
- `pnpm ci:frontend` gate (typecheck, client tests, workbench tests, build).
- Docs: `pnpm docs:generate`, then `uv run pytest tests/architecture/test_documentation.py -q` from `apps/api`.
