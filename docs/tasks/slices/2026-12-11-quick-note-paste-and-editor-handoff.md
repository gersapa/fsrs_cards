---
title: "Quick Note paste formatting and full-editor handoff"
summary: "Quick Note keeps basic rich-text formatting on paste and can carry the current draft into the full Notes editor."
status: "Delivered"
date: "2026-12-11"
adrs: "0257"
schema: ""
---

# Quick Note paste formatting and full-editor handoff

## Objective

Let a learner copy a formatted explanation from ChatGPT or Obsidian into Quick
Note and keep its basic structure, without turning Quick Note into a rich-text
editor or adding a preview. Add a small chip that carries the current draft into
the full Notes editor when the note needs extra fields.

## Decisions

- Quick Note keeps auto-growing plain textareas and no preview.
- `src/media/pastedHtml.ts` becomes a general DOM-free clipboard HTML → Markdown
  bridge. It keeps headings, emphasis, lists, links, blockquotes, code, simple
  tables, the safe inline tags `<u>`/`<mark>`/`<sub>`/`<sup>`, remote images, and
  KaTeX/MathJax TeX annotations. It returns `null` for unformatted fragments so
  plain paste and the capture shortcuts keep native behavior.
- `src/media/pastedMath.ts` normalizes clearly-math `$...$` to `\(...\)` on paste;
  currency-like text is left alone. The card renderer is unchanged.
- The same bridge runs in the full note editor.
- The footer **Open in editor** chip applies the capture shortcuts and hands the
  fields, type, deck, and tags to the Notes editor. Quick Note closes and clears
  its draft.
- The handoff content stays in memory in
  `src/shell/noteEditorComposeSeed.ts` under a 15-second one-shot token. Events and
  the Notes panel config carry only the token.
- The chip is click-only and skipped by Tab, preserving the existing Tab path from
  Tags to Save.
- No backend, OpenAPI, schema, migration, or scheduling change.

## Changes

- `src/media/pastedHtml.ts`: the general HTML bridge (balanced math/code/table
  extraction, inline formatting, safe links/images, inline HTML preservation).
- `src/media/pastedMath.ts`: the `$...$` paste normalizer.
- `src/shell/fastAdd/FastAddDialog.tsx` and `.module.css`: paste integration and
  the Open in editor chip.
- `src/shell/noteEditorComposeSeed.ts`: the token-keyed draft handoff.
- `src/shell/events.ts`, `src/shell/Workbench.tsx`,
  `src/panels/notes/definition.ts`, `src/noteEditor/NoteEditor.tsx`: token
  plumbing, seeded new note, and already-open editor handling.
- Tests `tests/pastedHtml.test.ts`, `tests/pastedMath.test.ts`,
  `tests/noteEditorComposeSeed.test.ts`, `e2e/fast-add.spec.ts`, and
  `e2e/notes-editor.spec.ts`.
- Help pages `fast-add.md` and `note-editor.md`, architecture
  `workbench-shell.md`, ADR 0257, the roadmap bullet, and this record.

## Verification

- `pnpm vitest run tests/pastedHtml.test.ts tests/pastedMath.test.ts
  tests/noteEditorComposeSeed.test.ts tests/quickAdd.test.ts` passes (40 tests).
- `pnpm test` passes (192 files, 1700 tests).
- `pnpm typecheck` passes.
- `e2e/fast-add.spec.ts` passes (26 tests), including the new rich-paste,
  inline-math, and full-editor handoff cases.
- `e2e/notes-editor.spec.ts -g "keeps pasted HTML"` passes.
- `pnpm ci:frontend` passes, including the production build.
- `pnpm docs:generate`, `pnpm docs:check`, and
  `uv run pytest tests/architecture/test_documentation.py -q` pass.
