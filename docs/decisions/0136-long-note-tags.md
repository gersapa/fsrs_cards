---
title: "0136 — Long nested note tags"
summary: "Note tags were capped at 64 characters in the service, the tag repository, the assistant tag proposals, and the Fast Add UI; tags.name was String(64) and…"
status: "Accepted"
date: "2026-11-13"
---

# 0136 — Long nested note tags

- **Status:** Accepted
- **Date:** 2026-11-13
- **Amends:** ADR 0060 (tag proposals), ADR 0125 (FSZC tags)

## Context

Note tags were capped at 64 characters in the service, the tag repository, the assistant
tag proposals, and the Fast Add UI; `tags.name` was `String(64)` and `tags.name_fold`
`String(200)`. That cap blocks ordinary nested tags such as
`uworld::step1::biochemistry::metabolism::glycogen-storage-diseases::von-gierke` (92
characters). The UWorld Qbank exporter also needs a documented tag budget.

Anki has no fixed per-tag length or per-note count limit: `notes.tags` is one
space-separated `TEXT` column, empty segments are dropped, and `::` is the hierarchy
(`rslib/src/tags/mod.rs` and `rslib/src/storage/schema11.sql` in `ankitects/anki`). Its
practical ceiling is SQLite's `TEXT` capacity. The 64-character limit was FSRS Cards' own.

## Decision

- A canonical tag (NFC, trimmed, lowercased) may be up to **512 characters**. A note may
  carry up to **1,000 tags** totaling **64 KiB** of UTF-8 bytes. Nested tags use `::` and
  count as one tag.
- A new `modules/content/note_tags.py:normalize_note_tags` owns the canonicalization and
  caps. It is used by note creation, note updates (the final merged tag set), bulk tag
  add/remove, assistant tag application, and the `.fszc` parser. Existing request-level caps
  (20 tags per assistant proposal, 32 per bulk request, 50 per apply rule) stay.
- The `.fszc` parser validates tags before media ingestion and reports a record-level
  `invalid_record` error, so one bad tag skips one record rather than the container.
- Schema **42**, migration `0044_long_note_tags`: `tags.name` becomes `String(512)` and
  `tags.name_fold` becomes `Text`. `(user_id, name)` remains the unique key. 512 is chosen
  to stay below PostgreSQL's btree entry limit even for four-byte UTF-8 characters; a
  larger cap would need a hash-based unique index.
- The docs and the exporter spec state the caps and the Anki caveat: spaces separate tags in
  Anki, so use `::` and avoid spaces.

## Consequences

- Existing tags are at most 64 characters, so no data backfill is needed.
- The downgrade deletes tags longer than 64 characters and their `note_tags` rows and
  truncates `name_fold`; it is lossy when long tags exist.
- `name_fold` is `Text`; the `tag:` search remains a `LIKE` scan, not a new index.
- A per-tag cap above 512 would require replacing the plain unique key with a hash column.
- The Fast Add UI adopts the same 512-character limit; the editor input remains
  comma-separated and lets the server enforce the final set.
- The UWorld Qbank field table, source fallback, and tag budget are documented in
  `docs/help/transfer.md` and the exporter page (see ADR 0137 for the source behavior).
