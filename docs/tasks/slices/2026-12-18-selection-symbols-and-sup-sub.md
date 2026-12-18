---
title: "Selection menu superscript, subscript, and study symbols"
summary: "The right-click selection toolbar gains superscript/subscript toggles and a study-symbol grid in Review and Documents preview; clicking a symbol replaces the selected text and saves in place."
status: "Delivered"
date: "2026-12-18"
adrs: "0271"
schema: ""
---

# Selection menu superscript, subscript, and study symbols

## Objective

Extend the right-click selection formatting toolbar (Review live card, trail peek, and
Documents preview) with Superscript/Subscript toggles and a grid of common study
symbols, and add Superscript/Subscript to the Notes and Document editor toolbars. No
backend, OpenAPI, schema, migration, FSRS, or generated-client changes.

## Decisions

- `noteTypes/inlineFormat.ts`: add `superscript` (`<sup>…</sup>`) and `subscript`
  (`<sub>…</sub>`) to the inline format vocabulary, active state, tag scanner, and
  sanitized tags; export `INLINE_SYMBOLS` (18 study symbols: `↑ ↓ → ← ± × ÷ ≈ ≠ ≤ ≥ ° µ Δ
  α β ✓ ✗`) and pure `replaceInlineSelection` / `replaceNoteFieldSelection` transforms
  (reuse `locateNoteFieldSelection` incl. cloze slots; reject ranges crossing managed
  tags). `inlineFormatSelection.ts` detects `sup`/`sub` ancestors and adds `replace` to
  `CardMarkdownFormatTarget` / `CardMarkdownSelectionMenuRequest`.
- `noteTypes/SelectionFormatMenu.tsx` + CSS: six style buttons (`B`, `I`, `U`, `S`,
  `x²`, `x₂`) and a six-column symbol grid below the highlight swatches when
  `onInsertSymbol` is provided; buttons disable while busy.
- `shell/ContextMenu.tsx`: optional `width` (default 180) applied to the layer and used
  in viewport clamping; selection menus pass 240.
- `CardMarkdown.tsx`, `ReviewPanel.tsx`, `DocumentsPanel.tsx`: route symbol replacement
  through the existing immediate-save note-field/document-body update and in-place
  refresh path (fields only / body only; review reveal state, timer, session, and trail
  unchanged).
- `NoteEditor.tsx` and `DocumentEditorToolbar.tsx`: add Superscript/Subscript buttons
  next to Bold/Underline/Strike using the existing selection wrapping.
- Docs: ADR 0271, workbench/domain-model/workbench-session architecture notes, and
  note-editor help.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/inlineFormat.test.ts tests/cardInlineFormatMarkup.test.ts tests/selectionFormatMenu.test.ts` — 3 files, 44 tests passed.
- Full workbench unit suite: 204 files, 1834 tests passed.
- `pnpm workbench:typecheck` passed.
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/inline-formatting.spec.ts --workers=1 --project=chromium` — 7 passed (incl. new superscript/subscript/symbol Review test and Document preview symbol replacement).
- Targeted editor specs: `e2e/documents-editor.spec.ts -g "selects all, undoes, redoes"` and `e2e/notes-editor.spec.ts -g "toolbar previews, collapses fields"` passed.
- Docs: `pnpm docs:generate`, then `uv run pytest tests/architecture/test_documentation.py -q` from `apps/api`.
