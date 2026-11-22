---
title: "0170 — RSD: retention at a specific date"
summary: "Add RSD, predicted recall on a chosen study day, as a derived scope filter and Browser column outside the SQL grammar, carried through facets, exports, sessions, and saved searches."
status: "Accepted"
date: "2026-11-21"
---

# 0170 — RSD: retention at a specific date

- **Status:** Accepted
- **Date:** 2026-11-21
- **Related:** 0036 (card browser), 0045 (session scope), 0076 (search read model),
  0091 (browser metrics), 0096 (sidebar facets), 0099 (search layers),
  0167 (filter row builder), 0169 (exact tag filter).

## Context

The Browser’s recall value (`retrievability`) is always evaluated at the current instant.
Users planning toward an exam need the same estimate **at a chosen date** — the RSD column
and filter. RSD is a function of each card’s stability, the study-day elapsed time to the
target, and the preset’s FSRS-6 decay; it is computed by `fsrs_core`, not by SQL.

Every Browser filter so far is ordinary search grammar, compiled to SQL and mirrored by a
Python oracle (ADR 0076). Making RSD a grammar term would force the SQL compiler to stop
mid-query and hand off to the engine, breaking that parity for every consumer of search —
facets, counts, exports, and saved searches. RSD is therefore the one deliberate exception.

## Decision

- **RSD is a derived post-filter, never grammar.** The search box stays SQL-only. RSD
  travels as a typed scope parameter beside the query:
  `{ target_date, min, max, mode }`.
- **Value.** `R = FSRS-6 retrievability(stability, elapsed study days to the target,
  preset decay)`. It assumes **no reviews between now and the target date**. Cards with no
  stability or no last review (New cards and legacy rows) have no estimate.
- **Evaluation time.** The target is a local study day; the estimate is evaluated at the
  same clock time on that day. Elapsed is clamped at zero, so a target at or before the
  last review reads 100%. Past dates are allowed.
- **Filter row.** Target date first, then the `%` / `0.x` unit toggle, then min and max.
  The row requires a date and at least one bound; Apply stays disabled otherwise. One RSD
  condition per scope; the date belongs to the filter, not to each bound.
  The default date is the active exam plan’s date when one exists, otherwise today + 30.
- **Nulls.** Include RSD matches only cards with an estimate. Exclude RSD also matches
  cards with no estimate (Option A, consistent with the other nullable ranges), disclosed
  by a row hint.
- **Column.** Named **RSD (Recall at date)**, hidden by default. It reads the **applied**
  date only. With no applied date it computes nothing, shows `-` in every cell, and its
  header carries a hint. Cells show two decimal percentage places (`84.32%`); the tooltip
  shows four (`84.3187%`) plus the target date and the no-reviews caveat. Sorting uses full
  precision and is available only while the column is active and dated.
- **One scope object for every consumer.** The Browser list, its count, the filter strip’s
  preview count, sidebar facet counts, exports that use a search scope, and review
  sessions all resolve the same `{ query, rsd }` scope.
- **Facet counts match the table.** Today `GET /v1/browser/counts` is library-wide and has
  no query. This slice makes it scope-aware: it accepts the same query, case sensitivity,
  and RSD condition, resolves candidate card IDs, applies RSD, and aggregates the passing
  subset. This is a deliberate behavior change — counts reflect the active search while one
  is present. With no query and no RSD they equal today’s totals, and no candidate
  collection or engine work runs. The existing facet interplay and rollups are unchanged.
  **Scope-aware counts are the chosen option.** RSD-only counts were rejected because they
  would still disagree with the table whenever a query is active.
- **Exports are faithful.** `SearchScope` gains an optional `rsd`; JSON, CSV, notes table,
  cards table, and deck-archive exports honour it. Explicit-selection, collection, and
  plain-deck scopes are unaffected. The RSD condition narrows the exported set; exported
  rows do not gain an RSD value column.
- **Sessions honour the visible set.** `ScopeSchema` gains the same optional `rsd`, stored
  in the scope JSON so a session created from a filtered Browser reviews the same cards.
  Older sessions load it as absent.
- **Saved searches carry it.** The browser-local `SavedSearch` record gains an optional
  `rsd`; Save filter and Save search store it, and older entries remain valid.
- **The pin snapshots it.** Pinning captures `{ grammar, meaning, rsd }` together, so a
  pinned view keeps its target date; unpinning folds the layers back and clears the RSD
  condition with the rest.
- **It applies after semantic retrieval.** A meaning narrows the candidate notes first;
  RSD then filters their cards, consistent with the rule that a meaning never bypasses
  card-level conditions.
- **Per-card cache, built in this slice.** RSD is cached process-wide per user keyed by
  target study day, stability, last review, and decay. A review changes one card and
  invalidates only that card. The table, facets, exports, and sorting reuse one map; no
  background worker is added. The cache is a global LRU capped at **200,000 card entries**
  (about 45 MB per process at roughly 228 bytes per card) and **two dates per user**; the
  least recently used date map is evicted first.
- **One condition, no donut.** A filter carries at most one RSD condition. RSD is monotonic
  in stability, so a donut only combines bands that call for opposite actions (review the
  weak, postpone the strong). Cross-term OR is a later group-builder feature.
- **Contract change, no schema change.** `GET /v1/browser/cards`, the count/preview
  endpoints, the export `SearchScope`, and the session `ScopeSchema` change; OpenAPI and
  the generated client are regenerated. There is no migration.
- **The parity invariant remains.** SQL and Python agree for every grammar query. RSD is
  explicitly excluded from the grammar and is evaluated only by the service and engine.

## Consequences

- Any new consumer of a Browser scope must accept and forward `rsd`; forgetting it silently
  widens the set.
- RSD adds one engine pass over the matching cards. Measured cold: 20k ≈ 0.07–0.12 s,
  50k ≈ 0.17 s; a cache hit is milliseconds. Facet queries and exports pay that pass only
  when RSD is present.
- Facet counts need a passing-ID set. The implementation uses a temporary table of passing
  card IDs joined by the existing facet aggregation, preserving tag rollups and current
  facet semantics on SQLite and PostgreSQL.
- The cache is process-local. A future multi-worker deployment caches per worker; that is
  acceptable because values are deterministic and cheap to rebuild.
- The UI needs one clear date. Two different RSD dates in one filter are not supported.
- Documentation: the search architecture records the exception; user help and architecture
  descriptions update with the implementation.
