---
title: "0156 — Unified transfer surface, mixed CSV, import reports, and table exports"
summary: "Replace the format-oriented Transfer panel with one file-first Import/Export surface, a shared positional CSV engine for mixed note types, in-memory import reports, and notes/cards table exports."
status: "Accepted"
date: "2026-11-19"
---

# 0156 — Unified transfer surface, mixed CSV, import reports, and table exports

- **Status:** Accepted
- **Date:** 2026-11-19
- **Amended:** 2026-11-20 — the CSV mapping renders as two selector lists (special columns
  and fields) without drag targets, and the preview groups rows by note type; see the slice
  follow-up.
- **Amended:** 2026-11-20 — delimited fields are Tab or Pipe only and tag lists are
  comma-separated with quoting; see ADR 0160.
- **Implementation:** delivered on branch `transfer-redesign` in slices 1–11; see
  [Import/export redesign](../tasks/slices/2026-11-19-transfer-redesign.md).
- **Amends:** 0011 (import/export scope), 0048 (Multiple Choice CSV convention), 0052
  (CSV import), 0054 (CSV export), 0055 (scoped export levels), 0125 (`.fszc` specialized
  container), 0153 (Q&A delimited import/export), 0154 (retire Notes JSON and
  full-metadata CSV), 0155 (deck archive).
- **Related:** 0004 (note types), 0053 (note identity), 0105 and 0116 (media references),
  0134 (note type files), 0138 (workstream ownership), 0141 (generated documentation).

## Context

The Transfer panel grew format-first: Standard and Specialized modes, nested Import and
Export tabs, and separate blocks for CSV, Library JSON, `.fsz`, `.fszd`, and `.fszc`. Scope,
destination, tags, duplicate handling, and results are re-implemented per format, so the
surface is hard to scan and each format drifts. Library JSON is a user-facing format that
duplicates archive functionality, and a user must choose the format before choosing a file.

CSV import is also single-note-type and column-mapped with per-field drop targets, which
cannot express a table that mixes note types or resolves a note type and deck per row. The
report vocabulary differs by endpoint (`added`/`updated`/`ignored`), detail rows are capped
without a full log, and there is no notes-table or cards-table export that mirrors the CSV
import contract.

CSV and archives were established in ADR 0011, 0052, 0054, 0055, 0151, 0153, 0154, and
0155; those decisions remain authoritative for fidelity, media, and archive semantics. This
ADR changes the surface, the CSV model, and the report/table contracts.

## Decision

### Surface

- One **Transfer** panel with exactly two top-level tabs: **Import** and **Export**. The
  Standard/Specialized split and the Library JSON UI are removed; Library JSON stays an
  API-only contract for automation and the assistant record workflow.
- Import is **file-first with auto-detection**. The extension is a hint; the archive or
  container manifest is authoritative. A mismatch warns and requires confirmation.
  Ambiguous or unsupported files stop before any write. One run imports one logical item;
  a split set is selected by its `part01` parent only.
- Import reads **File → Destination → Options → Field mapping** with a compact preflight and
  a sticky action bar. Import is disabled only for blocking errors. Behavior settings are
  remembered; destination, tag text, and mapping are not. Drag/drop is confined to the
  Import surface.
- Export offers five formats: collection archive (`.fsz`), deck archive (`.fszd`), notes
  table (`.csv`/`.tsv`), cards table (`.csv`/`.tsv`), and UWorld container (`.fszc`). It is
  context-aware: a deck row opens Deck archive, Browser selection or the note editor opens
  Notes table, a normal open defaults to Deck archive, and `.fszc` is offered only when the
  scope resolves to one UWorld note type. One shared scope control is filtered per format.
- Export shows a summary before save and a result banner after save; there is no inline
  text preview.

### Mixed CSV import

- An optional **First row contains column names** toggle (default on). One shared
  **positional** field mapping applies to every note type: regular column N maps to field N
  of the row's note type. Special columns are excluded from positional numbering.
- Six special columns: note type, deck, tags, GUID, priority, and retention. `#key:value`
  header lines remain editable hints. The note-type cell carries the note type's display
  name; import accepts a key or name so a table can move between libraries. An old generated
  key with no local match is resolved by its base key or normalized display name (including
  an `(imported)` copy). An unknown type is a row error: the other rows still import and the
  report lists the failed rows with that type name.
- Tag separator is Semicolon (default) or Whitespace. HTML is auto-detected with an
  editable toggle.
- Existing notes are handled by **Update / Preserve / Duplicate** (`preserve` aliases the
  existing `ignore` mode). In Duplicate mode a supplied GUID that already exists is skipped
  and a new note gets a fresh GUID. Match scope uses the row's resolved deck.
- Priority is 1–5. Retention accepts `90`, `90%`, or `0.90` and exports as `90%`.
- Files are UTF-8/BOM tolerant with comments, RFC-style quoting, delimiter detection, short
  rows padded, extra cells ignored, and blank lines skipped. Missing deck paths are created;
  unknown note types are row errors. An empty first field is a row error.
- Preview shows up to 10 rows, grouped by the mapped note-type column (every type gets a
  row past ten types, capped at 30 with a notice), capped at 200 displayed columns. The
  mapping is two selector lists — special columns and the note type's fields — with no drag
  targets; a single resolved type shows its real field names and several types show
  `Field 1…N`.
- Import runs in **one transaction**: row-level savepoints skip invalid rows; a fatal error
  or cancel rolls back every row. This is a deliberate change from the chunked default and
  is opt-in through the shared engine.

### Import reports

- One in-memory, user-scoped, bounded `ImportReportRegistry` stores the full detail log per
  run with a TTL and a size cap. It returns exact New/Updated/Skipped/Failed counts, up to
  200 detail rows per group in the response, and a `report_id`.
- `GET /v1/import/reports/{id}` and `GET /v1/import/reports/{id}/log.csv` serve the stored
  report and its full log. The log columns are `row, action, note_id, guid, note_type, deck,
  code, message`.
- **Show in Browser** opens the Browser and replaces its filter with that group's note IDs.
  If a group exceeds the Browser's 200-ID load cap, the first 200 open with a notice while
  the full log remains downloadable. A cancelled import reports “No changes were made” and
  keeps the file and options ready to retry.

### Table exports

- **Notes table** supports every scope, writes a visible header plus `#separator`, `#html`,
  `#tags`, `#guid`, `#priority`, `#retention`, `#note-type`, and `#deck` directives, and
  offers six optional special columns. Defaults are HTML, tags, GUID, priority, and
  retention on; note type and deck off. Tab is the default delimiter. A single note type
  uses real field names; mixed note types use `Field N` and force the note type column.
- **Cards table** writes one row per active card with visible `Question` and `Answer`
  headers, tab delimiter, and HTML on; it carries no metadata columns.

## Consequences

- The panel is one surface over the existing services rather than five parallel flows.
- Mixed-note-type CSV becomes a first-class interchange; the UI no longer needs per-type
  mapping. The API keeps the old content-based inspect/CSV routes during rollout and
  retires UI usage before the routes.
- A single-transaction CSV import bounds memory and lock time with a row cap and savepoints;
  cancellation returns zero committed rows.
- Reports hold GUIDs and note IDs, so the registry is user-scoped, bounded, and expiring.
- The notes table round-trips into the CSV importer; the cards table is presentation-only.
- Library JSON remains available to automation clients; removing its UI does not remove its
  routes.
- OpenAPI, generated client, help, architecture, tests, and the slice record change with the
  implementation. No schema or migration change is required.

## Deferred

- Anki `.apkg`/`.colpkg`, Mnemosyne `.db`, and legacy Anki package formats.
- UI-driven split export; splitting remains a script.
- Deck settings inside `.fszc`.
- Automatic qbank duplicate matching.
- Whole-collection `.fsz` splitting.
- Migration or read support for old identity formats and old sidecar sets.
- Full merge of learning progress into existing notes.
- In-place note-type schema replacement.
- Deck-kind conflict handling until a deck-kind model exists.
