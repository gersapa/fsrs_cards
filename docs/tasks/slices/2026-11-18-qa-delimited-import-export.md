---
title: "Q&A delimited import/export"
summary: "Q&A CSV/TSV with advisory file headers, a drag/drop mapping preview, deck scopes, deck-path creation, and UI retirement of Notes JSON and full-metadata CSV."
status: "Delivered"
date: "2026-11-18"
adrs: "0153"
---

# Q&A delimited import/export

## Objective

Finish the regular text import/export for every default note type. CSV/TSV becomes the
Q&A interchange format: one note type and one destination deck per file, an optional
`#key:value` header block, a user-controlled column mapping preview, note GUIDs for easy
updates, and tags/priority/retention on every row. Full content stays in the archives.

## Requirement IDs / ADRs

ADR 0153; amends ADRs 0011, 0052, 0054, 0055, 0125 and 0151.

## In scope

- Optional `#key:value` header block: `separator`, `notetype`, `deck`, `tags`,
  `columns`, and the GUID/tags/priority/retention column numbers.
- Header hints applied to the import UI: note type, destination deck, fixed tags, and
  special columns.
- Drag/drop and dropdown mapping preview with target slots for fields, GUID, tags,
  priority, and retention.
- Q&A CSV export: fields, `note_guid`, `tags`, `priority`, `retention`, plus the header
  block; GUID inclusion can be turned off.
- Fields-only export retained for external SRS systems.
- CSV scopes for whole collection, deck, and deck + subdecks.
- Deck-path import: a `#deck` hint or a `deck_path` request creates missing decks.
- Notes JSON and full-metadata CSV retired from the UI; API compatibility remains.
- ADR, help, architecture, product brief, generated docs, and tests.

## Out of scope

- `.fszd` deck/notes archive and its split-set policy.
- `#notetype column` and `#deck column` per-row types/decks.
- Scheduling state, review history, media bytes, note types, and empty decks in CSV.
- Image Occlusion in Q&A CSV.
- Removing the Notes JSON or full-metadata CSV API endpoints.

## Acceptance criteria

- A Q&A export writes a `#` header block, the chosen note type’s fields, note GUID, tags,
  priority, and retention, and re-imports under Update.
- The import preview suggests the mapping from headers, lets the user drag or select a
  column per target, and sends only positional indices to the server.
- A Q&A file with a `#notetype` hint preselects that type; a `#deck` hint preselects an
  existing deck or creates the missing path on import.
- CSV export supports collection, deck, and deck + subdecks scopes.
- Notes JSON files show a retired message and cannot be imported from the UI.
- Full-metadata CSV is no longer offered in the UI; Library JSON and the archives remain.

## Verification

- Backend `pnpm ci:backend`: 1074 passed, 7 skipped; ruff and mypy clean.
- Frontend `pnpm ci:frontend`: 50 client tests, 905 workbench tests, typecheck and build
  passed.
- Transfer E2E: 3/3 passed, including the Q&A payload assertion.
- Backend scoped suites: `tests/unit/import_export/test_csv_parse.py`,
  `tests/integration/transfer/test_transfer.py`, and
  `tests/test_openapi_snapshot.py`.
- Client `tests/client.test.ts`; workbench `tests/importMapping.test.ts`.
- OpenAPI export and client generation rerun.

## Status

Delivered.

## Outcome

- `csv_parse.py` strips leading `#` lines, resolves the separator from `#separator`, exposes
  the header hints on `CsvInspectOut`, and treats `#columns` as a header-row alias.
- `csv_export.py` writes the `qa` format with the header block and the
  fields/GUID/tags/priority/retention columns; `include_guid` controls the GUID column.
- The import request gains `deck_path` and `create_missing_decks`; `_resolve_deck` uses the
  existing `ensure_deck_path` or an exact existing match.
- CSV export scopes accept collection and deck (with subdecks) and filter by the kept deck
  ids.
- The workbench applies header hints, renders `MappingPreview` with draggable column chips
  and target dropdowns, offers Q&A/Fields-only export, and blocks Notes JSON with a retired
  message.

## Follow-up

- `.fszd` deck/notes archive with split-set support.
- `#notetype column` and `#deck column` for mixed-type/mixed-deck files.
- Remove the Notes JSON and full-metadata CSV API endpoints in a later breaking contract
  change.
