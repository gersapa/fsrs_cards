---
title: "Retire Notes JSON and full-metadata CSV"
summary: "Remove the legacy Notes JSON import and full-metadata CSV export, including the legacy CSV GET, and update the client, workbench menus, tests, and docs."
status: "Delivered"
date: "2026-11-18"
adrs: "0154"
---

# Retire Notes JSON and full-metadata CSV

## Objective

Remove the two legacy transfer surfaces that the Q&A CSV slice left as API
compatibility. Q&A CSV and Library JSON are the replacements; full content remains in
`.fsz` and `.fszc`.

## Requirement IDs / ADRs

ADR 0154; supersedes the compatibility clauses in ADR 0153 and amends ADRs 0011, 0052,
0054, 0055, and 0153.

## In scope

- Remove `POST /v1/import/notes-json`, the Notes JSON inspect branch and schemas,
  `notes_json.py`, the service method, and the client method.
- Remove the Notes JSON UI branches and the retired-format message.
- Remove `format: "full"` from CSV, `include_metadata`, `BASE_COLUMNS`, the full writer
  branch, and `GET /v1/export/csv`.
- Reject old Notes JSON files with `422 notes_json_retired`.
- Keep Q&A and fields-only CSV, `include_guid`, the `#` header block, scoped CSV, and the
  GUID/tags/priority/retention/deck-path import options.
- Update the Note Editor and Browser export menus to JSON / Q&A CSV / Fields only.
- Add ADR 0154 and this slice record; update the help, architecture, brief, testing, and
  roadmap docs; regenerate indexes.

## Out of scope

- A new flat revision-carrying CSV format for AI editing.
- Removing Library JSON, `.fsz`, `.fszc`, or `.fsznt`.
- Schema or migration changes.
- Migrating the historical `.perf-analysis` scripts.

## Acceptance criteria

- The Notes JSON import endpoint is gone (404); inspecting a Notes JSON payload returns
  `422 notes_json_retired` with a clear message.
- The CSV `format: "full"` is gone (422); the legacy CSV GET is gone (405); Q&A is the
  default and fields-only remains.
- Old full CSV files still import through the Q&A mapping; mixed-type old files require
  one import per type.
- The Note Editor and Browser menus offer JSON, Q&A CSV, and Fields only; a mixed-type
  Browser selection explains that JSON is needed.
- The OpenAPI snapshot and generated client are current; docs indexes are current; no
  schema change.

## Verification

- Backend `pnpm ci:backend` (ruff, mypy, full pytest, OpenAPI snapshot).
- Frontend `pnpm ci:frontend` (client/workbench typecheck, tests, build).
- Transfer E2E and the Browse menu E2E.
- `pnpm docs:generate`, `pnpm docs:check`, and the documentation architecture test.
- Negative checks: Notes JSON endpoint 404; Notes JSON inspect 422 `notes_json_retired`;
  CSV GET 405; CSV `format: "full"` 422.
- Old full CSV import still succeeds; Q&A export from the Transfer panel, Note Editor,
  and single-type Browser selection succeeds.

## Status

Delivered.

## Outcome

- The backend removes the Notes JSON parser, route, inspect schema, report format, and
  the full CSV exporter/GET; Q&A is the CSV default.
- `RetiredNotesJsonFormat` maps to `422 notes_json_retired`.
- The client removes `importNotesJson`, the `"full"` format, and the no-scope GET.
- The workbench removes the Notes JSON branches, renames the menu actions to Q&A CSV, and
  guards mixed-type Browser selections.
- The Q&A ADR is renumbered to 0153 to resolve the duplicate with the Recycle Bin ADR;
  ADR 0154 records this removal.

## Follow-up

- If a flat AI-editing format is needed, add optional `revision`/`content_hash` special
  columns to Q&A CSV (and optionally `#notetype column`/`#deck column`).
- Migrate or retire the historical `.perf-analysis` Notes JSON scripts separately.
