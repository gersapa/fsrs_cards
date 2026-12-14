---
title: "Ad hoc Documents panel"
summary: "A standalone user-scoped Markdown document entity with one-document panel tabs, explicit Save, and Recycle Bin deletion."
status: "Delivered"
date: "2026-12-14"
adrs: "0259"
schema: "69"
---

# Ad hoc Documents panel

## Objective

Give the workbench a minimal, editable place for ad hoc Markdown documents
without introducing notes, cards, or scheduling. Documents are a standalone
library entity; scheduling and article behaviors remain deferred.

## Decisions

- `documents` is a user-scoped table with `document_id`, `user_id`, `title`,
  Markdown `body`, `deleted_at`, and timestamps. Not a note, not a card, no
  FSRS/review state, no search, retrieval, assistant, or export integration.
- One document per panel tab (`config.documentId`); several tabs/splits may show
  different documents. The command palette adds **New document** and **Open
  document…** (picker dialog); opening an already open document focuses it.
- Authoring is editable Markdown using `MarkdownFieldEditor`; pasted HTML is
  converted with `pastedHtmlToMarkdown`, files are ignored; Preview renders with
  `CardMarkdown`. Editing stays local until **Save** / Ctrl/Cmd+S and shows an
  unsaved-changes marker.
- Delete is soft delete into the existing Recycle Bin: Documents filter/count,
  restore, purge, and empty-bin support. Note/card listing is unchanged.
- Out of scope: scheduling, extracts, reading sessions, CSS override, media,
  tags, source URL, search, and import/export.

## Changes

- Backend: `modules/documents/` and `infrastructure/documents/` (CRUD service,
  repository, API `/v1/documents`), migration `0072_documents` (schema 69),
  composition/router wiring, error mappings, recycle-bin document support.
- Frontend: `panels/documents/` (`definition.ts`, `DocumentsPanel.tsx`,
  `DocumentsPickerDialog.tsx`), Workbench commands/picker wiring, layout
  schema, `documents.changed` event, and Recycle Bin panel updates.
- Contract: OpenAPI snapshot, generated client types, hand-written client
  methods, and client tests.
- Docs: ADR 0259, brief out-of-scope amendment, domain-model/database/
  workbench-panels updates, `docs/help/documents.md`, Recycle Bin help.

## Verification

- Backend: `tests/integration/documents`, `tests/integration/recycle_bin`,
  migration/schema-version assertions, ruff, mypy.
- Contract: `pnpm openapi:export`, `pnpm client:generate`,
  `pnpm client:typecheck`, `pnpm client:test`.
- Frontend: `pnpm workbench:typecheck`, `pnpm workbench:test`,
  `pnpm workbench:build`.
- Docs: `pnpm docs:generate`, architecture documentation tests, and the full
  `pnpm ci:backend` / `pnpm ci:frontend` gates.
