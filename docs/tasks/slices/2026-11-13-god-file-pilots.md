---
title: "God-file pilots"
summary: "Behavior-preserving extraction of the browser read model, Browse cell/tree helpers, and Note Editor draft helpers."
status: "Delivered"
date: "2026-11-13"
schema: "42"
---

# God-file pilots

## Outcome

Three move-only extractions reduced the largest workbench files without changing behavior:

- `modules/content/service.py`: the browser read-model helpers moved to
  `browser_read_model.py` (sort validation, row projection, study-day starts, count
  aggregation, and filter normalization).
- `panels/browse/BrowsePanel.tsx`: `countSuffix`, `dueCellClass`, the semantic rank/label
  helpers, and `SemanticMatchCell` moved to `SemanticMatchCell.tsx`; `DeckTreeNode` and
  `buildDeckTree` moved to `browseDeckTree.ts` with a pure test.
- `noteEditor/NoteEditor.tsx`: `exportFileBase`, `defaultOptions`, `previewText`,
  `sameFields`, and `sameOptions` moved to `editorDraft.ts` with a pure test. The
  localStorage helpers stayed in the editor.

## Evidence

- Backend content integration/unit tests pass; `ruff check .` and `mypy src` pass.
- Full workbench suite: 859 tests across 111 files.
- `pnpm workbench:typecheck` and `pnpm workbench:build` pass.
- Browse E2E: 11/11 pass; Notes editor E2E: 12/12 pass.
- New pure tests: `browseDeckTree.test.ts` and `editorDraft.test.ts`.
- No schema, API, or behavior change.
