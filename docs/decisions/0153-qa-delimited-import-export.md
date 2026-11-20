---
title: "0153 — Q&A delimited import/export and file headers"
summary: "Make CSV/TSV the one-note-type Q&A interchange format with an advisory # header block, a mapped column preview, deck scopes, and retired Notes JSON."
status: "Accepted"
date: "2026-11-18"
---

# 0153 — Q&A delimited import/export and file headers

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amended:** 2026-11-19 — the Q&A CSV UI is replaced by the shared notes/cards table and mixed positional CSV engine; see ADR 0156.
- **Amended:** 2026-11-20 — field separators are Tab or Pipe only and tag lists use commas
  with quoting; see ADR 0160.
- **Amends:** 0011 (import/export scope), 0052 (import formats and positional mapping),
  0054 (CSV export), 0055 (scoped export levels), 0125 (`.fszc` specialized container),
  0151 (full collection archive).
- **Related:** 0048 (Multiple Choice CSV convention), 0053 (note identity), 0105 and 0116
  (media references), 0129 (video/audio media), 0136 (long tags), 0138 (workstream
  ownership).

## Context

The full CSV was a metadata-rich, one-note-type export whose columns the importer ignored:
it mapped positionally to one selected note type and one deck, so “all note types” output
was not re-importable. Notes JSON duplicated the same content, and users needed a fast
text exchange that works for any existing note type, including clones, without a
specialized importer per type. Anki’s text importer already solves the mapping problem
with a per-column mapping UI and a `#key:value` header block; the owner asked to follow
that model while keeping fsrs_cards’ tags, priority, and retention.

## Decision

- **CSV/TSV is the Q&A interchange format.** One note type and one destination deck per
  file. One row is one note; cards are generated from templates.
- **The header block is optional and advisory.** Leading `#key:value` lines carry
  `separator`, `notetype`, `deck`, `tags`, `columns`, `guid column`, `tags column`,
  `priority column`, and `retention column`. Column numbers are 1-based. The parser
  converts them to 0-based indices for the client. `#notetype column` and `#deck column`
  are parsed and warned as unsupported in this slice.
- **The header row is required for the Q&A format.** Header names only suggest the
  mapping; the legacy positional path keeps its optional header.
- **The mapping is authoritative and user-controlled.** A preview maps file columns to
  target slots: the note type’s fields, then `note_guid`, `tags`, `priority`, and
  `retention`. The user can drag columns or use a dropdown per target. The request still
  sends positional column indices (`field_columns` plus the special-column indices), so
  the server never maps by header name.
- **Q&A columns:** the note type’s fields in ordinal order, then `note_guid` (default on,
  opt-out), `tags`, `priority`, and `retention`. Tags use `;`, and nested tags keep `::`.
- **Scopes:** Q&A CSV supports collection, deck, deck + subdecks, search, Browser
  selection, saved search, and note list. The destination deck is chosen in Import; a
  non-empty `#deck` preselects it and creates the missing path on import (`deck_path` plus
  `create_missing_decks`).
- **Identity:** a supplied GUID updates the matching note of the same type even when the
  first field changed; otherwise the normalized first field matches. Update/Ignore/
  Duplicate and match scope are unchanged.
- **Not in CSV:** scheduling state, review history, media bytes, note types, and empty
  decks. `.fsz` (collection) and the future `.fszd` (deck/notes) carry those.
- **Image Occlusion is excluded from Q&A CSV** because it is image-based. Export omits it
  with a warning; the archives carry it.
- **Retirements:** Notes JSON is removed from the UI (the API endpoint remains for
  compatibility); the full-metadata CSV is removed from the UI (the API `full` format
  remains for compatibility). Library JSON v2 stays as the structured document and
  `.fsz` payload.
- **Parsing:** UTF-8 with BOM tolerance, RFC 4180 quoting, quoted newlines, a guessed or
  explicit separator, and the required header row.

## Consequences

- A deck with mixed note types exports as one Q&A file per note type. A single mixed-type
  file is a future `#notetype column` extension, not this slice.
- The header block is a convenience for self-describing files and external tools; the UI
  mapping remains authoritative.
- Existing positional CSV imports continue to work when no `note_type` header is present.
- The full-metadata CSV and Notes JSON remain API-only compatibility surfaces and should
  be removed in a later breaking contract change.
- Documentation, help, OpenAPI, client, tests, and the slice record move with this change.
