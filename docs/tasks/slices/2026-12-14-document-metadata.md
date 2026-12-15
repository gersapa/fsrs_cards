---
title: "Document metadata fields"
summary: "Documents gain title derivation, context, collapsible Markdown summary, source, and document-owned tags with note suggestions and picker filtering."
status: "Delivered"
date: "2026-12-14"
adrs: "0260"
schema: "70"
---

# Document metadata fields

## Objective

Extend the ad hoc Documents entity beyond `title` and `body` so documents can
carry context, a summary, a source, and tags for organization and a future
resurfacing design, without adding scheduling, search, or export.

## Decisions

- Keep `body` as the schema, API, and UI name; do not rename it to `content`.
- Add `context` (plain text), `summary` (Markdown), `source` (plain text), and
  document-owned tags (`document_tags`), with validation limits and canonical
  tag normalization shared with note tags.
- Fill an empty title once from the first visible Markdown body line, then
  never overwrite it; it stays editable.
- Render Preview metadata only when non-empty; the summary collapses to three
  lines with Show more / Show less local state.
- Suggest existing note tags in the Tags field without writing note tags; show
  tag chips and a local tag filter in the Open document picker.
- Recycle Bin list/restore/purge behavior is unchanged; purge explicitly
  deletes a document's tag rows.

## Changes

- Backend: `shared/tags.py`; documents models, repository, service, schemas,
  and API output; migration `0073_document_details` (schema 70); schema version
  constants; recycle-bin purge cleanup; integration and migration-pin tests.
- Contract: OpenAPI snapshot, generated schema, client test fixtures.
- Frontend: `panels/documents/documentTitle.ts` with unit tests;
  `DocumentsPanel.tsx` Details section, metadata preview, summary collapse;
  `DocumentsPickerDialog.tsx` chips and tag filter; Workbench create payload.
- Docs: ADR 0260, domain-model/database/workbench-panels updates,
  `docs/help/documents.md`, slice road map and deck-options migration pointer.

## Verification

- Backend: `tests/integration/documents`, `tests/integration/recycle_bin`,
  migration/schema-version assertions, ruff, mypy.
- Contract: `pnpm openapi:export`, `pnpm client:generate`,
  `pnpm client:typecheck`, `pnpm client:test`.
- Frontend: `pnpm workbench:typecheck`, `pnpm workbench:test`,
  `pnpm workbench:build`.
- Docs: `pnpm docs:generate`, architecture documentation tests, and the full
  `pnpm ci:backend` / `pnpm ci:frontend` gates.
