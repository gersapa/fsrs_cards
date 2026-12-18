---
title: "Click caret and symbol insertion in rendered text"
summary: "A plain click in rendered Review or Documents preview text places a caret and opens the study-symbol palette; choosing a symbol inserts it at the mapped source offset and saves in place."
status: "Delivered"
date: "2026-12-18"
adrs: "0272"
schema: ""
---

# Click caret and symbol insertion in rendered text

## Objective

Let a learner click inside rendered text in Review (live card and trail peek) or the
Documents preview to place a caret and insert a study symbol at that point, without
selecting or replacing surrounding text.

## Decisions

- `noteTypes/inlineFormatSelection.ts`: add `resolveInlineCaret` (uses
  `caretPositionFromPoint` / `caretRangeFromPoint`, accepts only source-annotated text
  nodes in one block, rejects ignored elements/math/code/links/media) and caret
  request/target types on `CardMarkdownFormatting`.
- `noteTypes/inlineFormat.ts`: add `isInlineInsertOffset` / `insertInlineText` (reject
  offsets inside managed HTML tags), `mapClozeCaretOffset`, `locateNoteFieldCaret`, and
  `insertNoteFieldText` for Review field mapping including cloze answers/hints.
- `noteTypes/CardMarkdown.tsx`: handle plain primary clicks, map the annotated offset
  through the normalized offset map, and call the surface's caret request; right-click
  selection and text selection behavior unchanged.
- `noteTypes/SelectionFormatMenu.tsx` + new `noteTypes/CaretSymbolMenu.tsx`: shared
  `InlineSymbolGrid` powers both the selection toolbar and the new visible caret marker
  overlay + compact symbol palette.
- `panels/review/ReviewPanel.tsx`: caret state for live card and trail peek; insert
  routes through the inline edit chain and existing note update + card/trail refresh.
  `panels/documents/DocumentsPanel.tsx`: caret insertion saves only the document body.
- `docs/decisions/0272-click-caret-symbol-insertion.md`; Level 2 (basic in-place edits)
  and Level 3 (full inline typing) registered as deferred roadmap follow-ups.
- No backend, OpenAPI, schema, migration, FSRS, or generated-client changes.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/inlineFormat.test.ts tests/cardInlineFormatMarkup.test.ts tests/selectionFormatMenu.test.ts` — 3 files, 48 tests passed.
- Full workbench unit suite: 204 files, 1838 tests passed.
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/inline-formatting.spec.ts --workers=1 --project=chromium` — 9 passed, including Review and Documents preview caret-click symbol insertion.
- `pnpm ci:frontend` gate (typecheck, client tests, workbench tests, build).
- Docs: `pnpm docs:generate`, then `uv run pytest tests/architecture/test_documentation.py -q` from `apps/api`.
