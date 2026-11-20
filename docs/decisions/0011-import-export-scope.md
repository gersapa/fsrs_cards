---
title: "0011 — Import/export scope"
summary: "Users need to move content in and out and other applications must be able to read the library. Anki's .apkg format is the largest migration source but includes…"
status: "Accepted"
date: "2026-10-31"
---

# 0011 — Import/export scope

- **Status:** Accepted
- **Date:** 2026-10-31
- **Amended:** 2026-11-19 — the unified Import/Export surface, mixed positional CSV, import reports, notes/cards table exports, UWorld v2, and atomic split-set import are defined by ADRs 0156 and 0157.
- **Amended:** 2026-11-03 — the Multiple Choice CSV convention is defined by ADR 0048.
- **Amended:** 2026-11-03 — import formats, positional mapping, and note identity are defined by ADR 0052.
- **Amended:** 2026-11-03 — note GUIDs, master revisions, and canonical content hashes follow ADR 0053; the note identity foundation is schema 21.
- **Amended:** 2026-11-03 — export writes Library JSON v2 and a one-row-per-note positional CSV (ADR 0054).

## Context

Users need to move content in and out and other applications must be able to read the
library. Anki's `.apkg` format is the largest migration source but includes media,
templates, and scheduling history with many edge cases.

## Decision

- v1 supports:
  - CSV/TSV import with field mapping to a chosen note type, and CSV/TSV export.
  - Native JSON export/import with full fidelity: note types, notes, options, card
    definitions, decks, presets, and scheduling state.
  - Direct SQLite access through the documented schema.
- `.apkg`/`.colpkg` import/export is explicitly deferred. No placeholder code or
  dependencies are added for it.
- Import never fabricates reviews. Imported scheduling state is accepted only as explicit
  card state plus review history, validated against fsrs-core invariants.
- Export includes a `schema_version` and the library schema version.

## Consequences

- Anki users migrate via CSV and lose review history unless a later slice adds `.apkg`.
- The native JSON format becomes a compatibility surface and must be versioned.
- The schema documentation is part of the import/export contract.
