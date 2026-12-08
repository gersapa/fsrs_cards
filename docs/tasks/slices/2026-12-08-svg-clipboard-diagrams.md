---
title: "SVG diagrams from clipboard HTML"
summary: "Pasted SVG diagrams become image/svg+xml media and render as Markdown image references, without putting raw SVG into card fields."
status: "Delivered"
date: "2026-12-08"
adrs: "0240"
schema: "66"
---

# SVG diagrams from clipboard HTML

## Objective

Keep the diagrams that a rendered explanation puts on the clipboard as SVG. The field
should show the diagram and stay clean Markdown, and the SVG must never become inline
field markup.

## Decisions

- **Media, not markup.** `image/svg+xml` joins the canonical image types in the companion
  media store; fields reference it with `![alt](media:<uuid>)`. The workbench renders it
  through `<img>`, which disables scripts and external loads and isolates the SVG's CSS
  (ADR 0240).
- **Clipboard bridge.** The Markdown field editor and Fast Add read `text/html` after file
  items and before plain text. Inline SVG and `data:` images are extracted, active markup
  is stripped, dimensions are normalized from `width`/`height`/`viewBox`, and a white
  background is added. The generated `File` reuses the existing upload and insertion path.
- **Server validation.** Probing accepts `<svg>` roots, reads dimensions, rejects
  dimension-less or active SVGs, and applies the existing 10 MB and pixel caps. SVG
  responses carry a restrictive CSP for direct navigation.
- **Media companion schema 6 → 7.** Only the MIME check changes; no main schema or
  Alembic migration.
- Unsupported diagrams suppress the plain-text fallback and show a status hint, so the
  labels are not pasted as ragged text.

## Changes

- `probe.py` recognizes SVG, reads `viewBox`/dimensions, and rejects active content;
  `schemas.py` and the generated contract add `image/svg+xml`.
- `models.py`, `store.py`, and `blobs.py` add the MIME type, `.svg` storage extension,
  and the version 7 companion rebuild (versions 2–6 in place; PostgreSQL replaces the
  check).
- `media/api.py` serves SVG with a script-blocking CSP.
- `pastedDiagram.ts` extracts and normalizes clipboard diagrams; `MarkdownFieldEditor`
  and `NoteEditor` wire the paste callback; `FastAddDialog` shares the bridge.
- `editorMedia.ts` accepts SVG in pickers and drops and names it in rejection hints.
- Tests cover probing, upload/serving, the companion upgrade, extraction, normalization,
  and the media picker.

## Verification

- `uv run pytest tests/integration/media tests/unit/media tests/unit/backup
  tests/integration/transfer tests/test_openapi_snapshot.py
  tests/architecture/test_documentation.py tests/architecture/test_migration_heads.py
  tests/integration/test_migrations.py -q` passes.
- `uv run pytest tests/unit/media/test_probe.py` covers viewBox, explicit and percentage
  dimensions, active-content rejection, the pixel cap, and a dimension-less SVG.
- `uv run pytest tests/integration/media/test_media_migration.py` covers a v6 companion
  upgraded through both `migrate_companion_if_needed` and `build_media_store`, preserving
  descriptions and accepting an SVG row.
- `uv run ruff check .`; `uv run mypy src` pass.
- `pnpm openapi:export`; `pnpm client:generate`; `pnpm client:typecheck`;
  `pnpm client:test` (65 tests) pass.
- `pnpm workbench:typecheck`; `pnpm workbench:test` (172 files, 1484 tests);
  `pnpm workbench:build` pass.
- `tests/pastedDiagram.test.ts` covers SVG and nested extraction, dimension
  normalization, icon filtering, active-markup stripping, data-URL SVG/PNG, and the
  unsupported fallback.
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q` and
  `pnpm docs:check` pass.
- `playwright test e2e/paste-diagram.spec.ts` passes: pasting HTML with an inline SVG
  inserts `![diagram](media:<uuid>)`, the field text keeps no `<svg>`, and the preview
  renders the uploaded image.
- The targeted `fast-add` unsupported-image and `image-occlusion` reset tests pass after
  the image-hint text update.
