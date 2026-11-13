---
title: "0077 — One-row-per-card browser projection"
summary: "ADR 0076 added folded note text, sort projections, and SQL compilation. At 30k cards that reduced type-ahead from ~3.2 s to 0.2–0.6 s, but at 100k a request…"
status: "Accepted"
date: "2026-11-05"
---

# 0077 — One-row-per-card browser projection

- **Status:** Accepted; amends ADR 0076.
- **Date:** 2026-11-05
- **Related:** ADR 0036 (card browser), ADR 0076 (browser search read model),
  `docs/architecture/database.md`, `docs/architecture/workbench.md`.

## Context

ADR 0076 added folded note text, sort projections, and SQL compilation. At 30k
cards that reduced type-ahead from ~3.2 s to 0.2–0.6 s, but at 100k a request still
took ~2.1 s for an empty or common-text search and ~4.3 s for a field term. The
remaining cost is the four-table join (cards, definitions, notes, templates) and
the correlated field/tag lookups executed for every candidate card.

A prototype table with one row per actionable card, the same filters and sorting,
measured 74 ms (empty), 129 ms (common text), and 36 ms (`is:new`) at 30k. That is
the shape the browser actually reads.

## Decision

1. **Add `browser_cards` (schema 28)** with one row per actionable card. It stores
   the card's state/due/reps/lapses/stability/difficulty/last_review, priority,
   flag, suspension and burial, its note's deck and type, template key/name/
   ordinal, the note's fields and tags, the folded/raw text from ADR 0076, the
   sort/answer/tags keys, and fixed-length prefixes for indexed ordering.
2. **Maintain it transactionally** from the existing write paths:
   - note create/save/CAS edits resync the note's cards;
   - reviews and card resets update the card row through the card repository;
   - flags, suspensions, burials, and priorities resync the affected card;
   - tag writes update the note's tag columns;
   - card-definition add/soft-delete resyncs the note;
   - note-type field edits rebuild that type;
   - raw library restore and the repair entry point rebuild the user.
   The table is derived and rebuildable, excluded from export, and never the
   source of truth.
3. **Search reads the projection.** The compiler from ADR 0076 targets
   `browser_cards`; text terms use the folded/raw framed concatenation, `field:`
   and tag terms use the existing per-field/tag tables by note id, and all other
   terms use the card row. Sorting uses prefix indexes plus the full key for exact
   order. `browse_counts`, note-id/card-id resolution, and session query scopes use
   the same table.
4. **Match case** selects the raw or folded column; SQLite enables
   `case_sensitive_like` so raw matching is exact, and PostgreSQL `LIKE` is already
   case-sensitive.
5. **Fallback and rollback** are unchanged: an uncompilable expression uses the
   Python evaluator, and `FSRS_BROWSER_SEARCH_BACKEND=python` restores it globally.

## Consequences

- Every content/review write also maintains derived card rows. Normal edits touch
  one to three rows; reviews add one small update; imports/repairs rebuild in
  chunks. A future write path must call the projection writer or be covered by the
  drift test.
- The library file grows by one denormalized row per card. The projection is
  excluded from JSON/CSV export and rebuilt on restore.
- Text sort keys cannot be indexed in full on PostgreSQL because btree entries are
  size-capped; fixed prefixes carry the indexed order and the full key preserves
  exact order for collisions.
- At 100k cards, measured p95 is ~0.5 s for common text and ~0.7 s for a field
  term. This remains above the 250 ms target; the documented FTS/trigram stage
  (ADR 0076) is therefore the next escalation when collections approach 250k or the
  target is mandatory.
- The note-level read model from ADR 0076 remains the source for the card
  projection and the Python fallback.

## Validation

- SQL-vs-Python equivalence over the shared corpus, including offsets, sorts, and
  every condition class on SQLite (gated PostgreSQL coverage remains in the
  suite).
- A maintenance test mutates notes, tags, decks, and note-type fields, then
  compares the stored projection with a full rebuild.
- Migration 0028 backfills through the same writer and round-trips.
- Deterministic guards and `scripts/benchmark_browser_search.py` record the
  latency evidence.
