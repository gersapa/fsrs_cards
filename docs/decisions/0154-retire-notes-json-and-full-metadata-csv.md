---
title: "0154 — Retire Notes JSON and full-metadata CSV"
summary: "Remove the Notes JSON import and the full-metadata CSV export, and point the AI record workflow at scoped Library JSON."
status: "Accepted"
date: "2026-11-18"
---

# 0154 — Retire Notes JSON and full-metadata CSV

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amended:** 2026-11-19 — Library JSON remains API-only; the UI no longer offers the CSV/JSON export blocks; see ADR 0156.
- **Supersedes:** the compatibility clauses in ADR 0153 (Q&A delimited import/export)
  that kept Notes JSON and full-metadata CSV as API surfaces.
- **Amends:** 0011 (import/export scope), 0052 (import formats), 0054 (CSV export),
  0055 (scoped export levels), 0153 (Q&A delimited import/export).
- **Related:** 0053 (note identity and content hashing), 0059 and 0060 (assistant
  proposals and the AI Inbox), 0125 (`.fszc`), 0151 (`.fsz`).

## Context

ADR 0153 made Q&A CSV the regular text interchange and retired Notes JSON and the
full-metadata CSV from the UI while keeping their API surfaces for compatibility. Those
surfaces are weak:

- Notes JSON is import-only; there is no export path, and the assistant does not use it.
- The full-metadata CSV writes `revision` and `content_hash`, but the CSV importer has no
  revision column and ignores them; it cannot support a stale-edit workflow.
- The current assistant writes through validated proposals with a `content_hash`
  compare-and-set, not through files.
- The remaining legacy callers are tests and historical analysis scripts.

The owner chose to remove both now, as a deliberate breaking contract change, and to
remove the legacy `GET /v1/export/csv`.

## Decision

- **Remove Notes JSON completely.** Delete `POST /v1/import/notes-json`, the inspect
  branch and schemas, `notes_json.py`, the service method, the client method, and all UI
  references.
- **Remove full-metadata CSV completely.** Delete `format: "full"`, `include_metadata`,
  `BASE_COLUMNS`, the full writer branch, and `GET /v1/export/csv`.
- **Keep Q&A and Fields-only CSV.** `format: "qa"` is the default; `"simple"` remains the
  fields-only format. Keep `include_guid`, the `#` header block, collection/deck/search/
  note scopes, and the GUID/tags/priority/retention/deck-path import options.
- **Keep the shared engine.** `import_notes`, identity/hash/revision handling, Library
  JSON, `.fsz`, `.fszc`, and the schema are unchanged. No migration.
- **Reject old Notes JSON clearly.** Inspecting a root `format: "fsrs-cards-notes"` returns
  `422 notes_json_retired` with a message pointing to Q&A CSV or Library JSON. The old
  Notes JSON endpoint returns 404. The old CSV GET returns 405 because the POST remains.
- **Old full CSV files still import.** `/v1/import/csv` keeps accepting GUID/tags/
  priority/retention columns and ignores the legacy `revision`, `content_hash`,
  `note_type`, and `deck_path` columns. A mixed-type old file needs one import per note
  type.
- **AI record workflow uses scoped Library JSON.** The note-scoped Library JSON carries
  `guid`, `revision`, and `content_hash`; Q&A CSV carries the GUID but not the revision.
  A future flat revision format would add optional `revision`/`content_hash` special
  columns to Q&A.
- **No schema change.** The change is read-only and contract-only.

## Consequences

- Removing endpoints, the `"full"` CSV enum value, and the `"notes-json"` report format
  is a breaking API change. The OpenAPI snapshot and generated client move with it.
- Users can still import old full CSV files; old Notes JSON files are rejected with a
  clear message rather than a generic parse error.
- The Note Editor and Browser export menus offer **JSON / Q&A CSV / Fields only**. A
  mixed-type Browser selection must use JSON because Q&A is one note type per file.
- The AI editing direction now depends on scoped Library JSON until a flat
  revision-carrying CSV exists.
- `.perf-analysis` scripts that emit `fsrs-cards-notes` are historical; they will fail
  if run and can be migrated separately.
