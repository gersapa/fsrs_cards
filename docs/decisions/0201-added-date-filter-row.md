---
title: "0201 — Added date filter row"
summary: "Add Added relative-last-N-days and absolute study-day filters to the Browse filter rows and grammar, with added:N counting today; no schema, API, or OpenAPI change."
status: "Accepted"
date: "2026-11-24"
---

# 0201 — Added date filter row

- **Status:** Accepted
- **Date:** 2026-11-24
- **Related:** 0036 (card browser and search syntax), 0076 (search read model),
  0166/0167 (grammar-backed filter rows), 0169 (exact tag filter), 0170 (RSD row).

## Context

The Browse filter row builder (ADR 0167) offers date rows for **Last review** and **Due
date**, but nothing for when a card's note was **added**. Users need both a quick
"recently added" window (`1` is today, `7` is the last 7 days) and an absolute range for
isolating an import batch or notes created in a period. `added:N` existed for the first
case, but its implementation counted today plus N previous days, so `added:1` included
yesterday. An absolute window was not expressible at all.

## Decision

- **Relative semantics fixed.** `added:N`, `edited:N`, and `rated:N` now count today as
  day one: `N=1` is today, `N=7` is today plus the previous six days. The Python evaluator
  and SQL compiler both shift the window by `N - 1`; `due:N` keeps its existing meaning.
- **New absolute term.** `prop:added_day` joins `last_day` and `due_day` as an absolute
  study-day property. It compares `BrowserRow.created_day`, which the projection derives
  from `notes.created_at` with the user's study calendar — the same value the **Added**
  column shows and `added:N` uses.
- **Row.** The **Added** row in the Dates group has a Relative/Dates toggle. Relative
  shows one day-count input and emits `(added:N)`; Dates shows start and end
  `type="date"` inputs. In Dates either bound may be empty, bounds are inclusive, and
  start must be on or before end.
- **Serialization.** Dates emits
  `(prop:added_day>=YYYY-MM-DD prop:added_day<=YYYY-MM-DD)`; Exclude prefixes `-`.
  Saved filters, saved searches, the pin, export scopes, and sidebar facet edits therefore
  keep working without a second filter model.
- **Parity.** The Python evaluator compares `created_day`; the SQL compiler compares the
  UTC `created_at` against `_day_start_on(day)` and `_day_start_on(day + 1)`, so both
  apply the same study-day boundary. `created_at` is NOT NULL and already indexed per user,
  so no null guard, migration, or index is added.
- **No contract drift.** The grammar stays inside the existing `query` parameter. No
  schema, migration, API, OpenAPI, or generated-client change is required.

## Consequences

- Users can filter by a recent added window or an absolute range without typing grammar,
  and the generated query remains visible and editable.
- Older builds drop the unknown `added` draft term on load; this is acceptable for a
  browser-local draft.
- `created_day` stays internal; `BrowserRowOut` is unchanged.
- SQL and Python parity is covered by the shared corpus, the targeted equivalence suite,
  and a non-UTC study-calendar boundary test.
