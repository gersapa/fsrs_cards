---
title: "RSD delivery plan"
summary: "Executable slice plan for the RSD Browser column and derived scope filter, with ordered workstreams, file maps, gates, and handoff instructions."
status: "Archived"
date: "2026-11-22"
---

# RSD delivery plan

- **Archived:** 2026-12-05

## Purpose

This is the execution plan for ADR 0170 and the
[RSD slice record](../tasks/slices/2026-11-21-rsd-retention-at-specific-date.md). It breaks the work
into ordered slices so a fresh session can execute without improvising. The ADR is the
design authority; the slice record is the delivery contract; this plan is the work order.

## Non-negotiables

- Work on `rsd-retention-at-specific-date`.
- Read `CLAUDE.md`, `docs/SDLC-GOVERNANCE.md`, `docs/tasks/ownership.md`, and the slice
  roadmap before changing code.
- RSD never enters the search grammar, the SQL compiler, or the Python oracle. It is a
  derived scope filter evaluated by `fsrs_core` through the service.
- No schema or migration change. Contract changes follow the fixed order: API →
  `pnpm openapi:export` → `pnpm client:generate` → `pnpm client:typecheck` →
  `pnpm client:test`.
- Direction is `fsrs_cards → exam_revision → fsrs-full`. Never modify either sibling;
  never import their internals.
- Respect module boundaries: panels do not import panels, panels do not touch Dockview or
  Tauri, desktop access stays behind `src/platform/`, and UI uses `var(--token)` only.
- Run the scoped gate after every slice and the integration gate at the end. Report what
  passed and what remains.
- No commits, tags, or pushes unless the user asks.

## Planning findings that shape the work

1. **Facet counts are library-wide today.** `ContentService.browse_counts`
   (`modules/content/service.py:3599`) takes only `user_id`; `SqlBrowserRepository.aggregate_counts`
   (`infrastructure/content/repositories.py:3221`) aggregates the whole `browser_cards`
   projection, and the workbench calls `client.getBrowserCounts()` once at panel load
   (`BrowsePanel.tsx:990-1021`). They are not query-scoped. Making counts “include RSD” and
   still match the table therefore means making them **scope-aware (query + RSD)**. That is
   a deliberate behavior change, chosen as option A and specified in S3.
2. **There is no preview endpoint.** The strip’s preview calls
   `/v1/browser/cards?limit=1&sort=none` and reads `total`
   (`BrowsePanel.tsx:2095-2131`). RSD rides the same parameters there.
3. **One RSD type, shared.** Browse, Transfer export, and sessions all need the condition,
   so the frontend type and normalization belong in `apps/workbench/src/shell/` (e.g.
   `shell/rsd.ts`), not in `panels/browse`, which may not be imported by Transfer.
4. **Storage normalizers drop unknown fields.** `normalizeSavedSearches`
   (`shell/savedSearches.ts:26-62`) and `normalizePinnedSearch`
   (`panels/browse/pinnedFilter.ts:32-44`) rebuild objects field by field; both must learn
   `rsd` or saved/pinned RSD is silently lost.
5. **The browser projection lacks preset and version.** `BrowserRecord`
   (`modules/content/models.py:737`) has stability and last_review but no preset id, so RSD
   needs a lightweight card projection (`card_id, preset_id, stability, last_review,
   retention_override`) instead of full `Card` ORM loads for 20k rows.
6. **Two session paths exist.** The Start Session launcher
   (`panels/browser/BrowserPanel.tsx:157-191`) and the Browser’s review-set action
   (`reviewSelection`, `BrowsePanel.tsx:3781-3819`) must both forward RSD, or “Review the
   set now” can review a different set than the table.
7. **Counts are fetched once.** If S3 chooses scope-aware counts, the counts request must
   move with the search (debounced), and the Today section
   (`shell/sidebar/TodaySection.tsx:20,37`) must consume the same scoped result.
8. **`ContentService` is a process singleton** (`composition.py:306-315`), and endpoints
   run in a threadpool. The cache needs a lock around its LRU bookkeeping.

## Slice overview

| Slice | Deliverable | Depends on | Parallel with |
|---|---|---|---|
| S1 | RSD core: condition, evaluator, cache, unit tests | — | — |
| S2 | Browser cards list, count, preview, sorting | S1 | S3/S4/S5 after S1 |
| S3 | Scope-aware facet counts (query + RSD) | S1, S2 | S4, S5 |
| S4 | Session scope carries RSD | S1 | S3, S5 |
| S5 | Export `SearchScope` carries RSD | S1 | S3, S4 |
| S6 | Contract export + generated client | S2, S4, S5 | — |
| S7 | Shared RSD type, scope state, saved/pin, filter row | S2, S6 | S9 after S5, S6 |
| S8 | RSD column, header hint, display, sorting | S7 | S9 |
| S9 | Transfer read-only RSD date | S5, S6 | S7, S8 |
| S10 | E2E, help/architecture docs, full release gate | S8, S9 | — |

---

## S1 — RSD core

**Goal:** one validated condition type, one evaluator, one bounded cache, no API.

**Files**

- `apps/api/src/fsrs_cards_api/modules/content/rsd.py` (new)
- `apps/api/src/fsrs_cards_api/modules/content/service.py` (fields and methods)
- `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/repositories.py` (projection)
- `apps/api/tests/unit/content/test_rsd.py` (new)

**Steps**

1. Define `RsdCondition` as a frozen dataclass: `target_day: date`, `min_fraction:
   float | None`, `max_fraction: float | None`, `mode: Literal["include","exclude"]`.
   Validate: at least one bound, `0 ≤ min ≤ max ≤ 1`, mode known.
2. Add `CardRepository.list_rsd_inputs(user_id, card_ids)` returning `(card_id, preset_id,
   stability, last_review, retention_override)`, user-scoped and chunked. Do not load full
   `Card` objects for a 20k pass.
3. Implement the evaluator:
   - Resolve the user’s `StudyCalendar` and `now` once.
   - `target_day_start = calendar.day_start(StudyDay(target_day))`; use the same clock time
     on that date (e.g. `now.time()` on the target date) and `elapsed_study_days`.
   - Resolve the effective scheduler per `(preset_id, retention_override)` exactly as
     `_retrievability_for_cards` does (`service.py:3342-3388`), then use
     `config.parameters[-1]` (negative decay) with `engine.retrievability_at(...)` or the
     engine’s `retrievability` path. Never reimplement the formula.
   - New/no-last-review/no-stability cards return `None`.
4. Add `RsdCache` inside `rsd.py`:
   - `OrderedDict[(user_id, target_day), dict[card_id, (stability, last_review, decay,
     value | None)]]`.
   - Global cap 200,000 card entries, at most two dates per user; evict least recently
     used date maps first.
   - A `threading.Lock` around get/insert/evict.
   - Lookup compares stability, last_review, and decay; mismatch recomputes that card only.
5. Add `ContentService.resolve_rsd(card_ids, condition)` returning
   `dict[UUID, float | None]`, using the repository projection, settings, presets, and the
   cache. Keep it independent of the grammar.
6. Unit tests: engine parity for Include/Exclude bounds, null cards, past and future
   targets, target before last review (1.0), cache hit/miss, per-card invalidation,
   200k eviction, two-dates-per-user eviction, lock smoke.

**Acceptance:** no API change; values match `fsrs_core` for the same stability/decay/elapsed;
cache bounds hold under a synthetic 210k-entry test.

**Verify:** `uv run pytest tests/unit/content/test_rsd.py -q`, `uv run ruff check .`,
`uv run mypy src`.

---

## S2 — Browser cards, count, preview, sorting

**Goal:** RSD filters the card page and its `total`; sorting by RSD works; no RSD means
today’s path.

**Files**

- `modules/content/api.py` (`browse_cards` params, `_browser_row_out`)
- `modules/content/schemas.py` (`BrowserRowOut.rsd`)
- `modules/content/service.py` (`browse_cards`, `_retrievability_for_cards` reuse)
- `modules/content/browser_sort.py` (RSD sort keys)
- `apps/api/tests/integration/content/test_browser_api.py`
- `apps/api/tests/unit/content/test_browser_sort.py`

**API shape**

`GET /v1/browser/cards` adds `rsd_date: date | None`, `rsd_min: float | None`, `rsd_max:
float | None`, `rsd_mode: Literal["include","exclude"] = "include"`. Any RSD part without a
date, or a missing bound, is a 400 through the standard error envelope. Add
`BrowserRowOut.rsd: float | None`. Sort keys `ascending_rsd` / `descending_rsd` are valid
only with `rsd_date`.

**Steps**

1. Parse and validate RSD in the route; pass an `RsdCondition | None` to the service.
2. In `browse_cards`, when RSD is absent: keep the existing SQL branch and Python fallback
   untouched.
3. When RSD is present:
   - Resolve candidate card IDs with `uow.browser.card_ids_for_search` (SQL) or the Python
     matcher, exactly as today’s query resolution does.
   - `resolve_rsd(candidate_ids, condition)`, keep the passing set (Include: estimate in
     range; Exclude: estimate outside range **or** null).
   - `total = len(passing)`.
   - If sort is RSD, order passing IDs by full-precision value (ties keep the requested
     secondary/default order), slice the page.
   - Otherwise page the passing IDs through the SQL search with the requested sort; never
     pass a 20k `IN` list unbounded — use the existing 400-ID chunking precedent or a
     page-ID lookup for the slice.
   - Load page records and compute RSD values for those rows for display.
4. Mirror the values in `_browser_row_out` (`rsd=...`).
5. Add sort keys and missing-value behavior in `browser_sort.py`; RSD nulls sort last in
   both directions unless the existing policy says otherwise.
6. Tests: no-RSD regression (byte-identical page), Include/Exclude, null Exclude, past
   date, RSD sort, pagination, `total`, invalid combinations, `note_ids` + RSD, semantic
   `note_ids` + RSD.

**Acceptance:** the table and its count match the passing set; no RSD work without a date;
grammar parity suites unchanged.

**Verify:** the scoped backend tests plus `test_search_equivalence.py`.

---

## S3 — Facet counts (scope-aware, decided)

**Goal:** sidebar counts agree with the table’s scope. **Option A is confirmed.**

Today’s counts are library-wide (`browse_counts` has no query). Option A makes them
scope-aware: `/v1/browser/counts` gains `query`, `case_sensitive`, and the RSD parameters;
the server resolves candidate IDs, applies RSD, and aggregates only the passing cards.
Counts then match the table under any query+RSD combination. This deliberately changes the
current library-wide totals whenever a search is active; with no query and no RSD they equal
today’s totals. RSD-only counts (option B) are rejected.

**Files:**

- `modules/content/api.py` (`browse_counts`)
- `modules/content/schemas.py` (counts request params)
- `modules/content/service.py` (`browse_counts`)
- `infrastructure/content/repositories.py` (`aggregate_counts`)
- `apps/api/tests/integration/content/test_browser_api.py` (counts tests)
- Workbench counts call (`BrowsePanel.tsx:990-1021`, `TodaySection.tsx`)

**Steps:**

1. Extend the counts request with query, case sensitivity, and RSD.
2. Resolve candidate IDs and the RSD passing subset with the S1/S2 helpers.
3. Constrain `aggregate_counts` to the passing set: the base subquery over `browser_cards`
   (`repositories.py:3231-3246`) must join a passing-ID temp table (portable SQLite and
   PostgreSQL) or an equivalent bounded filter. Preserve the existing grouping, rollups,
   and suspended/buried semantics.
4. Return the same `BrowserCountsOut` shape.
5. Frontend: refresh counts with the effective scope, debounced with the search; the Today
   section reads the same result. Without a query/RSD, counts must equal today’s totals.
6. Tests: counts equal the table under query only, RSD only, and both; empty passing set;
   Exclude nulls; no-scope regression.

**Verify:** counts tests, SQLite/PostgreSQL gated suite, `pnpm workbench:test`.

---

## S4 — Session scope

**Goal:** a session started from the filtered Browser reviews the same cards.

**Files**

- `modules/sessions/schemas.py` (`ScopeSchema`)
- `modules/sessions/models.py` (`SessionScope` JSON)
- `modules/content/models.py` (`CardFilter`)
- `modules/content/service.py` (`_scope_card_ids`, `scope_card_ids`)
- `modules/sessions/service.py` (`_plan_inputs`)
- `apps/api/tests/integration/sessions/test_sessions.py` (and ahead/filtered suites)
- Frontend: `panels/browser/BrowserPanel.tsx`, `panels/browse/BrowsePanel.tsx`

**Steps**

1. Add optional nested `rsd` to `ScopeSchema` and `SessionScope.to_json/from_json`; older
   scope JSON loads it absent.
2. Add optional RSD to `CardFilter` and apply it in `_scope_card_ids` beside the query
   intersection (`service.py:4201-4266`).
3. Store it in the session snapshot; include it in the API scope output.
4. Frontend: forward `rsd` from the Browser review-set path and the Start Session launcher.
5. Tests: filtered session from an RSD scope matches the Browser page; Include/Exclude
   nulls; old scope JSON; no RSD unchanged.

**Verify:** `uv run pytest tests/integration/sessions -q`.

---

## S5 — Exports

**Goal:** search-scoped exports honour RSD; other scopes do not change.

**Files**

- `modules/import_export/schemas.py` (`SearchScope`)
- `modules/import_export/service.py` (`_resolve_json_scope`, `_resolve_csv_scope`)
- `modules/content/service.py` (`search_note_ids` or a shared RSD-aware resolver)
- All format consumers inherit through note IDs: `infrastructure/import_export/export_v2.py`,
  `csv_export.py`, `notes_table.py`, `cards_table.py`, `modules/import_export/archive_export.py`
- `apps/api/tests/integration/transfer/` (JSON, CSV, notes table, cards table, fszd/fszc)

**Steps**

1. Add optional nested `rsd` to `SearchScope`.
2. Add a content resolver that returns note IDs for `query + rsd` (cards passing RSD →
   their note IDs), user-scoped and soft-delete aware.
3. Use it in both scope resolvers; collection, deck, and explicit-note scopes unchanged.
4. Test every format: same notes as the visible filtered set; no RSD regression; invalid
   RSD rejected with the standard envelope.
5. Do not add an RSD value column to exported rows.

**Verify:** `uv run pytest tests/integration/transfer -q`.

---

## S6 — Contract

**Steps**

1. After S2/S4/S5 schemas are final: `pnpm openapi:export`, `pnpm client:generate`,
   `pnpm client:typecheck`, `pnpm client:test`.
2. Update `packages/api-client/src/client.ts`: `BrowserSearchOptions` (RSD fields),
   `BrowserSort` (`ascending_rsd`/`descending_rsd`), `SearchScope`, `ScopeSchema`/start
   session types.
3. Add client tests for parameter serialization and scope round-trips.
4. Backend snapshot test must pass with no hand edits to `schema.d.ts`.

**Verify:** `uv run pytest tests/test_openapi_snapshot.py -q`, client gates.

---

## S7 — Frontend scope, saved searches, pin, RSD filter row

**Goal:** the user can set a date and range, apply it, save it, pin it, and see the list
filter.

**Files**

- `apps/workbench/src/shell/rsd.ts` (new)
- `apps/workbench/src/shell/savedSearches.ts`
- `apps/workbench/src/panels/browse/pinnedFilter.ts`
- `apps/workbench/src/panels/browse/elementFilter.ts`
- `apps/workbench/src/panels/browse/BrowseFilterStrip.tsx` (+ CSS)
- `apps/workbench/src/panels/browse/BrowsePanel.tsx`
- `apps/workbench/src/panels/browse/savedSearches.ts` (re-export)
- `packages/api-client/src/client.ts`
- Unit tests: `elementFilter.test.ts`, `savedSearches.test.ts`, `pinnedFilter.test.ts`,
  `browse.test.ts`

**Steps**

1. `shell/rsd.ts`: `RsdCondition` `{ targetDate: "YYYY-MM-DD"; min: number | null; max:
   number | null; mode: "include" | "exclude" }`, normalized to fractions, validation,
   `describeRsd`, `rsdEquals`, `defaultRsdDate()` (latest plan `target_at` via
   `client.getLatestPlan()`, else today + 30, local study day).
2. Saved searches: add optional `rsd`; `normalizeSavedSearches` preserves it; Save filter
   stores the draft RSD, Save search stores the applied one.
3. Pin: add `rsd` to `PinnedSearch`; move storage to `pinned-search.v3` and migrate v2/v1;
   pin snapshots `{ grammar, meaning, rsd }`; unpin clears all three; `normalizePinnedSearch`
   preserves it.
4. `elementFilter.ts`: add `rsd` as a filter term with a date-first control. It participates
   in the row cap, validation, descriptions, draft persistence, and the one-Include rule,
   but **`buildFilterFragment` must not emit it** and `parseFilterFragment` must not parse
   it. Add `rsdFromRows(rows)` and `rowsWithRsd(rows, rsd)`.
5. Strip: add the RSD row renderer (date input, unit `%`/`0.x`, min/max), default date on
   add, validation message; pass the RSD condition to `previewCount(fragment, rsd)`; Apply
   passes rows (panel derives RSD); Clear clears RSD.
6. BrowsePanel: keep `appliedRsd` separate from `draftRows`; load from saved search/pin;
   send RSD to cards, counts, preview, export scope, and session; show the applied date in
   the filter chip/summary; clear on Clear/unpin.
7. Saved-filter manager: badges and preview include RSD; Load restores it.
8. Unit tests: build/parse exclusion, validation, default date, draft round-trip, saved
   search/pin migration, request parameter building.

**Acceptance:** Apply changes both the query and RSD; draft edits do not change the table
until Apply; saved/pinned RSD survives reload; clearing removes it.

**Verify:** `pnpm workbench:typecheck`, `pnpm workbench:test`.

---

## S8 — RSD column

**Files**

- `panels/browse/browseUtils.ts` (`BrowseColumnId`, `BROWSE_COLUMNS`, `DEFAULT_VISIBLE_COLUMNS`)
- `panels/browse/BrowsePanel.tsx` (header, cell, sort, tooltip)
- `panels/browse/browseMenuModel.ts` (Columns/Sort By entries)
- `panels/browse/columnWidths.ts` and `panels/browse/savedSearches.ts` (automatic)
- `packages/api-client/src/client.ts` (`BrowserSort`)
- `tests/browse.test.ts`, `tests/browseMenuModel.test.ts`

**Steps**

1. Add `"rsd"` to `BrowseColumnId`; register `{ id: "rsd", label: "RSD (Recall at date)",
   defaultVisible: false, numeric: true, ... }`. Keep it out of `DEFAULT_VISIBLE_COLUMNS`.
2. Render the cell from `row.rsd`: `-` when null, otherwise `(value * 100).toFixed(2) + "%"`.
   Tooltip: four decimals, the applied target date, and “assumes no reviews before this
   date.”
3. Header: label plus the applied date when present; a hint when the column is visible but
   no RSD date applies. Set `aria-sort` only while an RSD date exists.
4. Sorting: add `ascending_rsd`/`descending_rsd`; make the header sortable only when the
   column is active and dated. Clicking cycles asc/desc/none like the other columns. When
   the date is cleared, fall back to the previous non-RSD sort and drop the RSD sort state.
   Menu Sort By exposes RSD only under the same condition.
5. Column visibility/width persistence and saved-column normalization work automatically;
   verify in tests.
6. Tests: default hidden, cell formatting, null `-`, tooltip, sort only with a date, sort
   fallback, menu entries.

**Verify:** `pnpm workbench:typecheck`, `pnpm workbench:test`, build.

---

## S9 — Transfer read-only RSD

**Files**

- `panels/transfer/export/exportModel.ts` (`ResolvedExportScope`, `resolveExportScope`,
  `exportStateFromIntent`)
- `panels/transfer/export/ScopeSection.tsx` (saved-search scope display)
- `panels/transfer/export/ExportSummary.tsx` / `ExportScreen.tsx` (summary line)
- `packages/api-client/src/client.ts` (export scope requests)
- `tests/exportModel.test.ts`, `tests/exportScopes.test.ts`, `e2e/transfer.spec.ts`

**Steps**

1. Carry optional `rsd` in `ResolvedExportScope` for search scopes.
2. When a saved search with RSD is selected, resolve `{ kind: "search", query, rsd }` and
   show “RSD <date>” read-only in the scope summary. No date control in this slice.
3. Send `rsd` in the JSON/CSV/notes-table/cards-table/fszd/fszc search scope.
4. Tests: saved search with RSD exports the filtered set; no RSD unchanged; date displayed
   read-only.

**Verify:** export model tests and `e2e/transfer.spec.ts`.

---

## S10 — E2E, docs, release gate

**E2E (extend `e2e/browse-element-filter.spec.ts` and `browse-interaction.spec.ts`)**

- Add an RSD row: date default from plan/today+30, min/max, unit toggle, Include/Exclude.
- Null cards: `-` in the column and Exclude matching them.
- Column hidden by default; enable via the column menu; `-` without a date; header hint.
- Values and tooltip; sorting only when dated; fallback on clear.
- Saved filter and saved search round-trip; pin round-trip; Clear removes RSD.
- Export scope with RSD; “Review the set now” matches the table.
- No RSD: identical behavior and no engine work (assert via timing? no; assert no `rsd`
  parameter in requests and unchanged rows).

**Docs**

- `docs/help/browse.md`: filter row, column, sorting, tooltips, defaults, nulls, saved/pin.
- `docs/help/transfer.md`: saved-search RSD date read-only.
- `docs/architecture/workbench.md`: move RSD from “Planned” to delivered; describe the
  scope object, filter row, column, sorting, counts, saved/pin, and no-grammar exception.
- `docs/architecture/scheduling.md`: session scope RSD delivered.
- `docs/architecture/database.md` only if export scope contract text lives there.
- Slice record: status Delivered, verification evidence; roadmap entry and delivered log;
  `pnpm docs:generate`.

**Release gate**

- `pnpm ci:backend`, `pnpm ci:frontend`
- Migration round-trip (unchanged, still verify)
- `pnpm ci:postgres` when `TEST_POSTGRES_URL` is set
- `pnpm e2e e2e/browse-element-filter.spec.ts e2e/browse-interaction.spec.ts e2e/transfer.spec.ts`
- `uv run pytest tests/architecture/test_documentation.py -q`
- Desktop gates only if the change touches desktop or packaging (it does not).

---

## Execution order

1. S1 → S2.
2. Run S3 (scope-aware, option A); S4 and S5 can start in parallel after S1.
3. S6 after S2/S4/S5.
4. S7 → S8; S9 can run once S5/S6 are done.
5. S10 last.

If two workers run in parallel, one owns backend files (`service.py`, schemas, repositories)
and the other owns frontend files; they must not both edit `packages/api-client/src/client.ts`
or the generated schema. S6 is a single owner.

## Handoff instructions

Paste this into the executing session:

```text
You are executing the RSD delivery plan in D:\_Projects\fsrs_cards.

1. Read, in this order:
   - CLAUDE.md
   - docs/SDLC-GOVERNANCE.md
   - docs/tasks/ownership.md
   - docs/archive/rsd-delivery-plan.md (the work order)
   - docs/decisions/0170-rsd-retention-at-specific-date.md (design authority)
   - docs/tasks/slices/2026-11-21-rsd-retention-at-specific-date.md (delivery contract)

2. Confirm the branch is rsd-retention-at-specific-date and the tree contains only the
   RSD docs. Do not commit, tag, or push unless the user asks.

3. Execute the slices in order: S1, S2, S3, S4/S5 in parallel, S6, S7, S8, S9, S10.
   After each slice, run its scoped gate and report what passed and what remains.

4. S3 is decided: scope-aware counts (query + RSD, option A). Implement it as written.
   Counts become dynamic and must equal today's totals when no query and no RSD are
   present. Do not switch to RSD-only counts.

5. Hard rules:
   - RSD never enters search grammar, search.py, search_sql.py, or the Python oracle.
   - No schema or migration change.
   - Contract order: API -> pnpm openapi:export -> pnpm client:generate ->
     pnpm client:typecheck -> pnpm client:test. Never hand-edit
     packages/api-client/src/generated/schema.d.ts.
   - Do not modify fsrs_core or exam_revision.
   - One owner for shared files: packages/api-client/src/client.ts, the generated schema,
     and apps/api/src/fsrs_cards_api/modules/content/service.py. Do not let two workers
     edit them.
   - Keep the shared RSD type in apps/workbench/src/shell/ (Browse and Transfer both need
     it); do not put it in panels/browse.
   - Use var(--token) only; no panel-to-panel imports.

6. Commands:
   - Backend: cd apps/api; uv run ruff check .; uv run mypy src; uv run pytest <paths>
   - Frontend: pnpm workbench:typecheck; pnpm workbench:test; pnpm workbench:build
   - E2E: pnpm e2e e2e/browse-element-filter.spec.ts e2e/browse-interaction.spec.ts
     e2e/transfer.spec.ts
   - Docs: pnpm docs:generate; pnpm docs:check;
     cd apps/api; uv run pytest tests/architecture/test_documentation.py -q
   - Integration gate: pnpm ci:backend; pnpm ci:frontend

7. Final report must list:
   - Slices completed and their commit-free file changes.
   - Every command run and its result.
   - The chosen S3 option and the counts behavior.
   - Any deviation from ADR 0170 or this plan, with the reason.
   - What remains unimplemented or untested.
```

## Definition of done

- ADR 0170 behavior matches the code.
- No RSD work when no RSD condition is present.
- Facet counts and table agree under the chosen S3 option.
- Exports and sessions are faithful to the visible scope.
- Saved searches and pins round-trip RSD.
- Column is hidden by default, shows `-` without a date, two decimals, four-decimal
  tooltip, and sorts only when dated.
- Unit, integration, architecture, E2E, and documentation gates pass.
- No schema or migration change; OpenAPI and generated client are current.
