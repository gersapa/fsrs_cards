---
title: "0054 — Library JSON v2 and positional CSV export"
summary: "The importer now accepts Library JSON v2, Notes JSON, and positional CSV, but export still wrote the old flat JSON v1 and one-row-per-card CSV. That made a…"
status: "Accepted"
date: "2026-11-03"
---

# 0054 — Library JSON v2 and positional CSV export

- **Status:** Accepted
- **Date:** 2026-11-03
- **Amended:** 2026-11-19 — Library JSON is API-only in the UI; the notes/cards table exports replace the positional CSV surface (ADR 0156).
- **Amends:** ADR 0011 (export scope) and ADR 0052 (export was left unchanged in the import slice).
- **Related:** ADR 0053, ADR 0055, and `docs/architecture/synchronization.md`.

## Context

The importer now accepts Library JSON v2, Notes JSON, and positional CSV, but export still wrote
the old flat JSON v1 and one-row-per-card CSV. That made a native export impossible to restore with
the new importer and made an exported CSV a poor round-trip source. It also left the AI-assisted
record workflow without a stable identifier or version in the exported row.

## Decision

### Library JSON export

- `GET /v1/export/json` writes the `fsrs-cards` **v2** document defined by ADR 0052:
  - `format`, `format_version: 2`, `schema_version`, `exported_at`;
  - note types (including hidden types) with their effective fields/templates and a `builtin`
    flag; `note_type_prefs` for built-in overrides;
  - presets, settings, priority labels, decks with full paths, groups, weight profiles;
  - notes keyed by `guid` with `revision`, `content_hash`, fields, tags, optional legacy
    Multiple Choice `options`, and nested `cards`;
  - each card carries `card_id`, template key, ordinal, priority, full fsrs-core state, and nested
    review logs; sessions carry their items.
- The exporter reuses the existing full-library read and reshapes it, so restore/export stay tied
  to the same storage contract.
- Field-based Multiple Choice does not export the `note_options` mirror (the fields are
  authoritative). Restore regenerates the mirror for every field-based MC note so presentations
  keep working; existing legacy option rows are preserved.
- The old `format_version: 1` export is retired. The importer already rejects v1.

### CSV export

- One row per **note** (not per card). Columns:
  `note_guid, revision, content_hash, note_type, deck_path, tags, priority, retention, <fields…>`.
- With a `note_type` query parameter, the field columns are exactly that note type's fields in
  ordinal order. Without it, the union of the exported notes' fields is used.
- `deck_id` and `note_type` filters are exact; an unknown note type is a 404.
- Field values keep the ADR 0048 Multiple Choice convention (`a) text` choices, `(a)`/`(b)(c)`
  correct). Scheduling state is a Library JSON concern and is not written to CSV.
- Priority is the first active card's priority; retention is written only when all active cards
  share one override.

### UI and client

- The Transfer panel's Export tab gains a **Note type** selector and Download JSON / Download CSV
  actions. The JSON text is the restorable Library JSON; the CSV text is the note-per-row format.
- `exportCsv` accepts `noteType`; `exportJson` returns the v2 document.

## Consequences

- ADR 0055 later adds scoped exports (single note, filtered sets, deck/subtree, collection) and a
  content-only simple CSV; this ADR's full CSV remains the round-trip format.
- A Library JSON export restores into an empty library with notes, cards, review history, groups,
  weights, sessions, settings, and note types.
- An exported CSV with a selected note type and deck re-imports with the same type and deck under
  **Update**: identical content reports unchanged because the GUID and canonical hash match.
- CSV no longer carries per-card scheduling columns. Use Library JSON (or the schema/SQLite) for
  scheduling interchange.
- `note_guid`, `revision`, and `content_hash` make an exported row self-identifying for the AI
  single-record workflow; the other metadata columns are informational and reserved by the
  importer's auto-mapping.
