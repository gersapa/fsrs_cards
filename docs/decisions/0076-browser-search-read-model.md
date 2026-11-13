---
title: "0076 — Browser search query plan, maintained read model, and Match case"
summary: "GET /v1/browser/cards takes ~2.9–3.4 s; the empty query takes ~3.2 s. ; SqlBrowserRepository.listforuser is ~1.8 s; browserrows decoration is ~2.9 s…"
status: "Accepted"
date: "2026-11-05"
---

# 0076 — Browser search query plan, maintained read model, and Match case

- **Status:** Accepted; amends ADR 0036. Amended by ADR 0077 (card-level projection) and
  ADR 0080 (relevance order keyed by ordered `note_ids`).
- **Date:** 2026-11-05
- **Related:** ADR 0003 (portable SQLite-first schema), ADR 0005 (fsrs-core boundary),
  ADR 0036 (card browser and search syntax), ADR 0072 (browse semantic mode),
  `docs/architecture/workbench.md`, `docs/architecture/database.md`.

## Context

ADR 0036 accepted a browser that loads every actionable card row per request and defers
an index-backed query to a later ADR. Measurements on a synthetic 30,000-card SQLite
library built from the real schema show the deferral no longer holds:

- `GET /v1/browser/cards` takes ~2.9–3.4 s; the empty query takes ~3.2 s.
- `SqlBrowserRepository.list_for_user` is ~1.8 s; `_browser_rows` decoration is ~2.9 s
  cumulative; the Python search filter is 60–140 ms and sorting ~80 ms.
- Raw SQL for the same text page plus count is ~130 ms.

The load path, not the grammar, dominates. The browser is used as type-ahead (Live mode
and Quick Search), so this is an interactive latency problem, not a batch-report cost.

## Decision

1. **Maintained search read model (schema 27).** Add derived, user-scoped data:
   - `note_search_fields`, one row per note field (all fields, including
     `exclude_from_search`, with a `searchable` flag), storing the canonical name, its
     casefolded form, and raw and casefolded values. `field:` must find excluded fields
     when named; bare terms only search rows with `searchable = true`.
   - `notes.search_text_raw` and `notes.search_text_fold`: the searchable values joined
     by U+001F with literal delimiters doubled, so a match cannot span two fields.
   - `notes.sort_text`, `notes.answer_text`, `notes.tags_text`; `decks.path_text` and
     `path_fold`; `card_templates.name_fold`; `tags.name_fold`.
   - The model is derived, excluded from JSON/CSV export, and rebuilt on restore. Its
     migration backfills through the same derivation code the application uses and is
     reversible.
2. **Transactional maintenance.** Repository writes keep the model in step with notes,
   tags, deck paths, and template names in the same transaction. Note-type field
   metadata changes, which can change searchability or the sort field without rewriting
   notes, explicitly rebuild every note of that type. Raw library restore rebuilds the
   user's model at the end of the import. A repair entry point can rebuild one user
   idempotently.
3. **Portable SQL evaluation.** A compiler in infrastructure turns the existing parsed
   expression into a SQL predicate over the read model and existing card tables. The
   Python evaluator in `modules/content/search.py` remains the semantic source of truth
   and the runtime fallback for any node the compiler cannot represent. Study-day
   windows are translated to boundary instants computed by `StudyCalendar` in Python;
   no timezone or day-start rule moves into SQL.
4. **Folding contract.** Text matching, plain and wildcard, is defined on
   `casefold()` in both evaluators. This resolves a corner case where the previous
   wildcard path used `re.IGNORECASE`, which does not full-fold characters such as
   `ß`/`SS`. Wildcard translation uses `*` → `%`, `_` → `_`, and escapes
   `!`, `%`, and `_` with `ESCAPE '!'`.
5. **Match case.** Raw and folded variants are stored, and a request flag selects
   case-sensitive (raw) or case-insensitive (folded) matching for text, `field:`, `tag:`,
   `deck:`, and `note:` terms. Sorting remains case-insensitive. The flag is exposed as a
   per-profile **Match case** toggle; counts and structured operators are unaffected.
6. **Page-only materialisation.** SQL filters, counts, sorts, and paginates; the service
   decorates only the returned page. `browse_counts` uses portable aggregates. The other
   search consumers (exports, statistics, session scopes, bridge) use the same compiled
   predicate so semantics cannot diverge.
7. **Rollback and diagnosis.** Compilation can be disabled with
   `FSRS_BROWSER_SEARCH_BACKEND=python`. The fallback logs condition classes and a query
   hash at debug level, never search text.

## Consequences

- Writes to content now also write derived rows: one metadata lookup per note type per
  transaction, a delete-and-insert of the note's field rows, and a note update. Bulk
  imports pay one rebuild pass. Location-only deck moves skip field projection.
- The library file grows by the read model. Backfill is a one-time migration cost,
  chunked and bounded by the collection size.
- PostgreSQL locale collation would order text differently from SQLite and Python, so
  text sort keys use explicit binary/C collation. Text sort keys and `search_text` are
  not indexed: PostgreSQL btree entries are size-capped, and note fields can exceed that
  limit. Text searches scan the read model until an index-backed stage is justified.
- Wildcard matching is now casefold-defined. Rare Unicode cases (`ß`/`SS`) may match
  where they previously did not; bare substring behavior is unchanged.
- The read model is another consistency surface. Drift is guarded by repository-level
  maintenance, a full write-path matrix test, an equivalence corpus against the Python
  evaluator, and the repair entry point. Derived drift never changes source content.
- A new OpenAPI parameter and browser preference appear with Match case; stored layouts
  and existing clients are unaffected because the parameter defaults to off.
- No result cache is introduced. The roadmap's server-cache option remains documented
  but unbuilt; it would add ~50 commit sites plus two raw write paths and time-dependent
  invalidation for a smaller gain than the SQL path.

## Validation

- SQLite and gated PostgreSQL equivalence suites compare totals, ordered card ids,
  every sort and direction, and every condition class against the Python evaluator.
- Migration backfill and round-trip tests compare every derived value to a recompute.
- The maintenance matrix covers create/update/convert/delete, tag add/remove/marked/leech,
  note-type field edits, deck rename/move, CSV/JSON import, and assistant approval.
- Deterministic guards assert the SQL path materialises at most one page, issues a
  bounded number of statements, and never calls `list_for_user`; timing is recorded by
  `scripts/benchmark_browser_search.py`, not asserted in CI.
- Client and Playwright tests prove stale requests are aborted and cannot render over a
  newer query.

## Revisit trigger

The read model is designed and benchmarked at 100k cards. If the collection exceeds
250k cards, or Browse p95 remains above 250 ms after this work, add an index-backed
candidate generator behind the same port: SQLite FTS5 with the `trigram` tokenizer and
PostgreSQL `pg_trgm` GIN over the same folded and raw columns, always retaining the exact
`LIKE` predicate. That requires its own reversible, dialect-gated migration and the same
equivalence corpus; it is not built before the trigger.
