---
title: "RSD: retention at a specific date"
summary: "Add the RSD Browser column and date-first RSD filter row, carried as a derived scope filter through counts, facets, exports, sessions, and saved searches, with a per-card cache."
status: "Delivered"
date: "2026-11-21"
adrs: "0170"
---

# RSD: retention at a specific date

## Objective

Let the Browser answer “what is each card’s estimated recall on this date?” and filter the
collection by that estimate, without turning RSD into search grammar or changing the SQL
search contract.

## Requirement IDs / ADRs

ADR 0170. Builds on ADRs 0036 (card browser), 0045 (session scope), 0076 (search read
model), 0091 (browser metrics), 0096 (sidebar facets), 0099 (search layers), 0167 (filter
row builder), and 0169 (exact tag filter).

## In scope

- An **RSD** Browser column, hidden by default, with a date-aware header hint, `-` cells
  when no date is applied, two-decimal percentages, and an exact-value tooltip.
- An **RSD** filter row: target date, `%` / `0.x` unit toggle, min and max, Include or
  Exclude, the Option A null hint, and validation requiring a date and at least one bound.
- A typed `{ query, rsd }` scope shared by the card list, count, filter preview count,
  sidebar facet counts, search-scoped exports, and session creation.
- Sidebar facet counts that include RSD, with the current facet interplay preserved.
- Export `SearchScope` and session `ScopeSchema` carry the optional RSD condition; older
  scopes and saved searches load it as absent.
- Saved filter and saved search records store the RSD condition.
- A process-local per-card RSD cache keyed by target study day, stability, last review, and
  decay.
- Backend, API, generated-client, unit, integration, architecture, and E2E coverage, plus
  the ADR, roadmap, and architecture updates.

## Out of scope

- Any `rsd:` term in the search grammar, the search box, or the Python SQL oracle.
- Two different RSD dates in one filter; cross-term OR groups.
- A dedicated RSD export format or an RSD value inside exported rows.
- Background precomputation, persisted RSD tables, or schema migrations.
- Changing the existing facet count semantics.

## Decisions

| Decision | Choice |
|---|---|
| Placement | Derived scope filter beside the query, not grammar |
| Label | **RSD (Recall at date)** in the term picker and column header |
| New cards | No estimate; `-`; Include excludes them, Exclude matches them |
| Target date | One per filter, required; local study day; past allowed |
| Evaluation | Same clock time on the target day; elapsed clamps at 0 |
| Default date | Exam plan date, else today + 30 |
| Bounds | At least one of min/max; `%` default with a `0.x` toggle |
| Column | Applied date only; hidden by default; `-` and header hint without a date |
| Precision | Two decimals in the cell, four in the tooltip, full float for sort/filter |
| Sorting | Available when active and dated; full-precision order |
| Facets | Counts become scope-aware (query + RSD); preserve facet interplay and rollups |
| Exports | `SearchScope` only; selection/collection/deck scopes unchanged; no RSD value column |
| Sessions | Carry RSD in the stored scope JSON |
| Pin | Snapshot `{ grammar, meaning, rsd }` together |
| Semantic layer | RSD applies after the meaning narrows the candidate notes |
| Transfer | A saved search's RSD date is shown read-only in this slice |
| Donut | Not offered; one RSD condition per filter |
| Cache | Built in this slice, per card, process-local |
| Cache cap | Global LRU, 200,000 card entries (≈45 MB), two dates per user |

## Open decisions

None.

**Facet counts are scope-aware (option A):** `GET /v1/browser/counts` accepts the same
query, case sensitivity, and RSD condition as the card list. This deliberately changes the
current library-total behavior while a search is active; with no query and no RSD the
counts equal today’s totals.

The detailed work order, file map, gates, and executor instructions are in the
[RSD delivery plan](../../archive/rsd-delivery-plan.md).

## Future (not this slice)

- A date control in Transfer for a search scope; this slice shows a saved search's stored
  date read-only.
- An RSD value column in exported rows.

## Algorithm

1. Resolve the SQL search to candidate card IDs (today’s path, unchanged).
2. If no RSD condition is present, continue exactly as today.
3. Load only `card_id, stability, last_review` for the candidates; resolve each preset’s
   decay once.
4. Compute `elapsed = current elapsed + (target study day − today’s study day)` and read or
   compute the cached RSD value per card.
5. Keep the passing subset and apply the SQL sort (or RSD sort, when selected).
6. For facets, join the existing aggregation against a temporary table of passing IDs.
7. For exports and sessions, resolve the same scope through the same helper.

## Acceptance criteria

- Enabling the column without an applied date performs no RSD work and shows `-` plus the
  header hint.
- With a date, cells show the estimate for that date; New cards show `-`.
- The filter selects exactly the cards whose estimate is inside the min/max range; Include
  and Exclude follow Option A.
- Changing the target date, bounds, query, or facet selection keeps the table, header count,
  preview count, and facet counts consistent.
- Exporting with a search scope containing RSD produces the same notes as the visible
  filtered set.
- “Review the set now” with an RSD filter reviews the same cards shown in the table.
- Saving and reloading a filter or search preserves the date and bounds.
- With no RSD condition, no engine pass, temporary table, or cache work occurs.
- The search grammar and its SQL/Python parity tests are unchanged.

## Verification

- `uv run pytest tests/unit/content tests/integration/content tests/architecture -q`
- `uv run pytest tests/integration/transfer -q` (search-scoped exports)
- `pnpm ci:backend`, `pnpm ci:frontend`
- `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck`
- `pnpm e2e e2e/browse-element-filter.spec.ts e2e/browse-search.spec.ts`
- `uv run pytest tests/architecture/test_documentation.py -q`

## Delivery evidence

Delivered 2026-11-22 on `rsd-retention-at-specific-date`; no schema or migration change.

- **Backend** — `RustFsrsEngine`-parity unit tests for the condition, target day, and cache
  (`tests/unit/content/test_rsd.py`, 22 tests); browser API RSD/Include/Exclude/sort/counts
  integration tests; session scope tests (`tests/integration/sessions/test_rsd_scope.py`,
  `tests/unit/sessions/test_scope_json.py`); export tests for JSON, CSV, notes table, cards
  table, and `.fszd` (`tests/integration/transfer/test_transfer_rsd.py`).
- **Contract** — `docs/contracts/openapi.v1.json` and
  `packages/api-client/src/generated/schema.d.ts` regenerated; client typecheck and 56
  client tests pass.
- **Workbench** — typecheck, 1,163 Vitest tests, and the production build pass; the RSD
  filter row, saved search/pin migration, and column/sort unit tests are included.
- **E2E** — `browse-element-filter.spec.ts` (including the new RSD test),
  `browse-interaction.spec.ts`, and `transfer.spec.ts`: 41 passed.
- **Integration gate** — `pnpm ci:backend` passed (1,263 passed, 7 skipped) after one
  unrelated review-undo test flaked on the first run and passed in isolation and on the
  rerun; `pnpm ci:frontend` passed (56 client tests, 1,169 workbench tests, typechecks,
  build). Migration round-trip passed on a disposable database. The PostgreSQL gated suite
  was not run because `TEST_POSTGRES_URL` is unset.
- **Docs** — this record, the roadmap, the delivered log, `docs:generate`, `docs:check`,
  and the architecture documentation test.
