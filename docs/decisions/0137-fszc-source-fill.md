---
title: "0137 — FSZC source fill and omitted-field preservation"
summary: "The “Uworld Qbank” note type has an optional source field for collection provenance (for example UWorld Step 1). A .fszc record often does not carry it, and…"
status: "Accepted"
date: "2026-11-13"
---

# 0137 — FSZC source fill and omitted-field preservation

- **Status:** Accepted
- **Date:** 2026-11-13
- **Amended:** 2026-11-19 — source fill now applies to the v2 container and its embedded or chosen existing note type; see ADR 0157.
- **Amends:** ADR 0125 (FSZC container import)

## Context

The “Uworld Qbank” note type has an optional `source` field for collection provenance
(for example `UWorld Step 1`). A `.fszc` record often does not carry it, and the user may not
remember the source at import time. Adding a single import-time value is not enough: the
same container can mix sources, and an Update that omits an optional field must not erase a
value the note already has.

## Decision

- The manifest accepts an optional `source` (1–200 characters). The Specialized import
  dialog has a **Source** field, prefilled from the manifest or the last source used, with a
  short recent-source list stored per profile. Nothing is sent to the library unless the
  import runs.
- The import engine applies a source default, not a pre-filled record:
  - Create fills an empty or missing source.
  - Update fills only an empty merged source; a supplied per-record `fields.source` and an
    existing note value win.
  - **Replace existing source values** is off by default and sets the source on every
    record when enabled.
  - An omitted `source` preserves the existing value; an explicit empty string clears it.
- The `.fszc` importer validates a completed copy of the record but passes only the
  **supplied** fields to `IncomingNote`. Omitted optional fields therefore preserve their
  existing values on Update; supplying an empty string clears them.
- If no source is available, the import is not blocked. The report counts
  `source_filled`, `source_replaced`, `source_kept`, and `source_missing`; a missing-source
  warning appears, and the preview suggests a batch tag such as
  `import::uworld-qbank::2026-11-13` so the notes can be found and corrected later. A
  per-record source is never fabricated.
- The import request gains `source` and `replace_existing_source`; the inspect response
  gains `source` and `records_without_source`. OpenAPI and the generated client are
  regenerated. No database migration is required for the source behavior; the recent-source
  memory is a profile-local preference.

## Consequences

- A mixed-source container is safe: per-record values win, and the replace checkbox is an
  explicit choice.
- Re-importing a container that omits `source` does not clear a source already on the note.
- A user who does not know the source can still import; the missing count and batch tag
  provide a path to correct it later.
- The manifest source is a hint and an import default; editing the Source field overrides
  it. The source field is shown only when the selected note type has a field named
  `source`.
