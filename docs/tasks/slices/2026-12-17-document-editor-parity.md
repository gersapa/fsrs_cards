---
title: "Document editor parity with the note field editor"
summary: "Documents gain standard CodeMirror undo/redo/select-all, note-editor clipboard and media features including SVG diagram paste, and a formatting toolbar mirroring the note editor's generic controls."
status: "Delivered"
date: "2026-12-17"
adrs: "0270"
schema: ""
---

# Document editor parity with the note field editor

## Objective

Make the Documents panel editor behave like the note editor's Markdown fields: standard
text-editing shortcuts (Ctrl/Cmd+A select all, Ctrl/Cmd+Z undo, Ctrl/Cmd+Y or
Ctrl/Cmd+Shift+Z redo), SVG diagram and media paste/drop/upload, rich HTML and math
paste conversion, media library insert/link/view, formatting and insert toolbar, and
Markdown source toggle — without note-type-only tools.

## Decisions

- `noteEditor/MarkdownFieldEditor.tsx`: install CodeMirror `history()`,
  `historyKeymap`, and a `Mod-Shift-z` redo binding; add `replaceRange`, `undo`,
  `redo`, `getValue`, and `onHistoryChange` to the field handle; annotate external
  value syncs with `Transaction.addToHistory.of(false)` so only user edits and
  command transactions enter history. The Notes editor's `FieldHistory` capture
  listener is unchanged and still owns undo there.
- `panels/documents/documentEditing.ts`: pure wrap-selection, line-prefix, indent,
  and block-wrap transforms matching the note editor's toolbar behavior.
- `panels/documents/DocumentEditorToolbar.tsx`: generic formatting/insert toolbar
  mirroring the note editor (Undo/Redo, B/I/U/S/highlight, colour, alignment, insert
  media menu, image URL, media library, insert link, link selection to media,
  horizontal rule, lists, indent/outdent, trademark, Markdown source). Cloze,
  Multiple Choice, image occlusion, capture shortcuts, note-type menus, and card
  preview are excluded.
- `panels/documents/DocumentsPanel.tsx`: wire body and summary editors through the
  note editor paste pipeline (`extractPastedDiagrams`, `pastedHtmlToMarkdown`,
  `normalizePastedDollarMath`), media upload (`uploadMedia` + `MediaContext.putLocal`
  + `media.changed`), `MediaPickerDialog` (insert/link), `MediaLinkViewer`, and
  transaction-based toolbar edits so undo/redo covers every edit. Explicit Save and
  Ctrl/Cmd+S remain unchanged.
- `panels/documents/documentEditing.ts` also resolves the preview shortcut: plain
  **E** in the active Documents preview switches to edit mode and focuses the body at
  the end; modified chords, key repeat, IME composition, text-entry targets, and open
  overlays keep the key. In edit mode E is ordinary text. With focus inside the
  Documents panel in edit mode, Ctrl/Cmd+W or Escape returns to Preview and keeps
  unsaved draft edits; open dialogs/menus/floating windows consume the key first.
- No backend, OpenAPI, schema, migration, FSRS, or generated-client changes.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/documentEditing.test.ts`
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/documents-editor.spec.ts --workers=1 --project=chromium`
  (select all, undo/redo, toolbar formatting; SVG diagram paste to media; library
  insert and link selection to media; preview E opens the editor focused on the body).
- Related specs: `e2e/inline-formatting.spec.ts`, `e2e/paste-diagram.spec.ts`,
  `e2e/notes-editor.spec.ts`, `e2e/notes-shortcuts.spec.ts`.
- Full workbench unit suite: `pnpm --filter @fsrs-cards/workbench test` (203 files,
  1801 tests passed).
- Typecheck and build: `pnpm --filter @fsrs-cards/workbench exec tsc --noEmit`;
  `pnpm --filter @fsrs-cards/workbench build`.
- Docs: `pnpm docs:generate`, then `uv run pytest tests/architecture/test_documentation.py -q`
  from `apps/api`.
