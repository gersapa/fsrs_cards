---
title: "Caret simple text edits, word deletion, and inline undo/redo"
summary: "Typing printable characters and spaces, deleting adjacent words, and in-memory multi-step undo/redo for all inline edits in Review and Documents preview."
status: "Delivered"
date: "2026-12-19"
adrs: "0272, 0273, 0274"
schema: ""
---

# Caret simple text edits, word deletion, and inline undo/redo

## Objective

Make the rendered-text caret in Review (live card and trail peek) and Documents
preview support simple typing (including Space), word deletion, and in-memory
multi-step undo/redo covering every inline edit, with immediate optimistic
display and coalesced saves.

## Decisions

- `noteTypes/inlineFormat.ts`: add `wordRangeInText`; reuse
  `insertInlineText`, `deleteInlineRange`, and field/cloze mapping helpers for
  typing and word deletion.
- `noteTypes/inlineEditHistory.ts` (new): pure `InlineEditHistory` (grouped
  typing/single-character deletes, redo invalidation, limit) and
  `caretOffsetAfterDelete`.
- `noteTypes/inlineFormatSelection.ts`: add `resolveInlineCaretWordDeletion`
  (within one annotated text node, safe at wrappers/markup), extend caret target
  and formatting contracts with `type`, `deleteWord`, `undo`, and `redo`
  restore results.
- `noteTypes/CardMarkdown.tsx`: optimistic local draft with `flushSync` and
  layout-effect caret restoration; capture listener handles printable keys,
  Ctrl/Meta+Backspace/Delete word deletion, Ctrl/Meta+Z undo, Ctrl/Meta+Shift+Z
  or Ctrl/Meta+Y redo, character deletion, and Escape; consumes keys before
  Review shortcuts; replaces the active caret after each edit/undo/redo.
- `panels/review/ReviewPanel.tsx`: centralized optimistic note-field controller
  with coalesced serialized `updateNote` saves, card/trail refresh, rollback on
  failure, and per-card/note history covering caret and selection edits for live
  and trail cards.
- `panels/documents/DocumentsPanel.tsx`: same optimistic `updateDocument` body
  controller, history, and rollback for preview caret and selection edits.
- `docs/decisions/0274-caret-text-edits-and-undo.md`; ADR 0272/0273 linked.
  Selection replacement, IME/paste, draft/Save-Cancel, and Level 3 full typing
  remain deferred. No backend, OpenAPI, schema, migration, FSRS, or
  generated-client changes.

## Verification

- Targeted unit (`tests/inlineFormat.test.ts`,
  `tests/selectionFormatMenu.test.ts`, `tests/inlineEditHistory.test.ts`):
  3 files, 48 tests passed.
- `pnpm --filter @fsrs-cards/workbench exec playwright test
  e2e/inline-formatting.spec.ts --workers=1 --project=chromium` — 14 passed,
  including typing/space, word deletion, multi-step undo/redo, selection-edit
  undo, trail-peek typing/undo, and Review shortcut isolation.
- `pnpm ci:frontend` gate (typecheck, client tests, workbench tests, build).
- Docs: `pnpm docs:generate`, then `uv run pytest
  tests/architecture/test_documentation.py -q` from `apps/api`.
