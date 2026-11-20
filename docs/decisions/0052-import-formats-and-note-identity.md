---
title: "0052 — Import formats, positional mapping, and stable note identity"
summary: "The first importer mapped CSV columns by header name, was strictly additive (re-importing the same file duplicated every note), and accepted a native JSON dump…"
status: "Accepted"
date: "2026-11-03"
---

# 0052 — Import formats, positional mapping, and stable note identity

- **Status:** Accepted
- **Date:** 2026-11-03
- **Amended:** 2026-11-19 — the shared positional CSV engine, per-row note type and deck, and single-transaction mode are defined by ADR 0156.
- **Amended:** 2026-11-03 — the GUID, revision, and canonical content-hash rules are refined by
  ADR 0053: new notes use UUID v7, master content is versioned by `revision`/`content_hash`, and
  Notes JSON may carry a base revision.
- **Amended:** 2026-11-03 — export is now implemented: Library JSON v2 and one-row-per-note CSV
  (ADR 0054); the "export unchanged" limitation no longer applies.
- **Amends:** ADR 0011 (import/export scope) and ADR 0048 (Multiple Choice CSV convention).
- **Supersedes:** the native JSON `format_version: 1` import format.

## Context

The first importer mapped CSV columns by header name, was strictly additive (re-importing the
same file duplicated every note), and accepted a native JSON dump that predated the note-type
work of ADRs 0030–0050 and did not validate note fields against their note type. Users need an
Anki-style import flow that is predictable for spreadsheets, supports a simple and a full JSON
format, and gives a reliable answer for updating existing content — including files with no
stable identifier.

This slice builds **import only**. Export keeps its existing endpoints and UI until the next
slice aligns it with the new full JSON format.

## Decision

### Formats

Three formats share one note import engine:

1. **CSV/TSV/delimited** — rows of fields mapped to one note type and one deck.
2. **Notes JSON** (`format: "fsrs-cards-notes"`, `format_version: 1`) — a note-centric document
   with fields, tags, priority, retention, and an optional GUID; one note type and deck chosen
   in Import options, exactly like CSV.
3. **Library JSON** (`format: "fsrs-cards"`, `format_version: 2`) — the full library document
   with note types, note-type prefs, decks by path, notes by GUID, cards, review logs, groups,
   weight profiles, sessions, and settings. It supports **restore** (empty library, full
   scheduling fidelity, one transaction) and **merge** (content only, fresh cards).

`format_version: 1` and the old `payload` wrapper are rejected with a clear 422; users re-export
from a version that writes the new format.

### CSV conventions

- Columns are positional. `field_columns` is aligned with the selected note type's fields in
  ordinal order and holds **0-based** column indices (`null` = not mapped). Header text is only
  a label that helps the user rearrange the mapping; the server never maps by name.
- The first note-type field is required. An empty first field is a row error.
- Metadata columns are also positional: GUID, Tags (split on `;`, `::` preserved), Priority
  (1–5), Retention (`0.80`–`0.97`, `90%`, or empty).
- The separator is guessed from the first 8 KiB among comma, tab, semicolon, pipe, colon, and
  space; the user can override it or choose a custom character. RFC 4180 quoting, BOM tolerance,
  quoted newlines, and blank-line skipping apply.
- A header row is optional. Short records are padded; records with more cells than the first data
  row are reported as row errors.
- The report identifies rows by 1-based logical record number (header = 1) and columns by
  0-based index. Valid rows are written; invalid rows are reported and skipped.

### Stable note identity

- `notes.guid` is a non-null string (max 64 characters), unique per user, assigned as
  `uuid4().hex` when a note is created. Migration `0020_note_guid` backfills existing notes.
- Matching order:
  1. **GUID** — a supplied GUID is authoritative. It matches an active note of the same type
     (regardless of deck), or the row creates a new note. A GUID belonging to another note type
     is a row error; a GUID belonging to a soft-deleted note is replaced with a fresh GUID and a
     warning.
  2. **First field** (only when no GUID is supplied) — Unicode NFC, trim, collapse whitespace,
     case-fold, compared within the match scope (Note Type, or Note Type and the selected deck's
     subtree). Several matches update the oldest with a warning.
- **Existing notes:** `update` (default), `ignore`, `duplicate`.
  - Update merges the mapped fields into the existing note's full field map, validates the
    result (required fields, strict Multiple Choice), and writes only when content changed.
    Deck, cards, FSRS state, due dates, flags, and suspensions are untouched. Tags are unioned
    with `tag_all`; `tag_updated` applies only when the note actually changed. Priority and
    retention change only when the row supplies a value. Identical content counts as
    `unchanged`.
  - Ignore leaves matched notes alone.
  - Duplicate always creates a new note with a fresh GUID; a GUID column is ignored in this mode.
- The row whose first field is unchanged but whose other fields changed updates the existing
  note; it is not a duplicate. A first field that changed cannot be matched in a GUID-less file
  and becomes a new note — this is why the GUID column and Library JSON exist.
- Deleting a note keeps its GUID row; the unique index therefore also covers deleted notes, and
  reusing a deleted GUID allocates a fresh one.

### Library JSON

- Notes reference their type by key and their deck by full `path`. Note types carry their
  effective fields/templates; `note_type_prefs` carries built-in renames, LaTeX options, hidden
  flags, and the multi-answer setting.
- Priority and retention are per card. Cards and review logs reference their preset by ID;
  deck, preset, card, log, group, profile, session, and session-item IDs are restore-only.
- Restore requires an empty content library (notes/cards/logs/sessions/groups/profiles/plans and
  user-owned custom note types; bootstrap decks/presets/labels are replaced). It validates every
  note against its note type and every card/log against fsrs-core invariants, and rolls back on
  any error. A built-in whose definition differs from the payload becomes a suffixed custom copy
  with a warning.
- Merge creates missing custom note types and deck paths, groups notes by note type and deck, and
  runs the shared note engine. Scheduling, review history, sessions, groups, weight profiles,
  settings, and presets are ignored with one warning. Merge is row-atomic with pre-validation;
  restore is all-or-nothing.

### Scope boundaries

- Import only: export remains the existing CSV and v1 JSON output in this slice. The next slice
  aligns export with Library JSON.
- No `.apkg`/`.colpkg`, HTML/rich-text rendering, media, math, per-row deck or note-type columns,
  or Anki `#key:value` metadata headers.
- The GUID is groundwork for a future online-update feature, not sync itself.

## Consequences

- Re-importing a CSV with Update is idempotent for unchanged content and updates changed fields;
  the old additive behavior is now `Duplicate`.
- The CSV request shape and the JSON import format are breaking changes; the client, OpenAPI
  snapshot, help, and tests move together.
- v1 JSON exports are not importable by this version until export is aligned. Native JSON
  remains content transfer, not a backup; use Settings backups for snapshots.
- The positional mapping makes duplicate or empty headers harmless, and makes export→import
  round-trips depend on explicit indices rather than spreadsheet header edits.
