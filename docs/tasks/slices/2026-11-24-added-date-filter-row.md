---
title: "Added date filter row"
summary: "Add an absolute Added study-day range to the Browse filter rows and the search grammar as prop:added_day."
status: "Delivered"
date: "2026-11-24"
adrs: "0201"
---

# Added date filter row

## Objective

Let Browse users filter cards by an absolute added-date window from the filter row builder,
without a second filter model. The new **Added** row writes ordinary search grammar and
survives saved searches, the pin, export scopes, and facet edits.

## Requirement IDs / ADRs

ADR 0201. Builds on ADRs 0036 (search syntax), 0076 (SQL/Python parity), 0166/0167
(grammar-backed filter rows), 0169 (exact tag filter), and 0170 (RSD row).

## In scope

- New **Added** term in the Dates row group, with a relative last-N-days mode (`1` is
  today) and an absolute start/end date mode.
- Grammar `prop:added_day` with all six comparison operators, evaluated over the note's
  added study day; `added:N` now counts today as day one.
- Python evaluator and SQL compiler parity, including the study-calendar boundary.
- Frontend serializer/parser round-trip, validation, storage normalization, and chip text.
- E2E coverage for adding the row, applying a range, narrowing it, and reloading the draft.
- Help, architecture, roadmap, ADR, and slice records.

## Out of scope

- Any schema, migration, API, OpenAPI, or generated-client change.
- Exposing `created_day` in `BrowserRowOut`.
- An Edited row (same pattern can follow later).

## Acceptance criteria

- The term picker lists **Added** in Dates; Dates shows two date inputs, and Relative
  shows one day count (`1` = today).
- Apply writes `(prop:added_day>=… prop:added_day<=…)` or `(added:N)`; Exclude prefixes
  `-`.
- Start after end and malformed dates block Apply with the existing messages.
- A saved filter or pin containing the group parses back to the same row.
- SQL and Python return the same cards, including across a non-UTC day-start boundary.
- The OpenAPI snapshot and generated client are unchanged.

## Verification

- `uv run pytest tests/unit/content/test_browser_search.py tests/integration/content/test_search_equivalence.py tests/integration/content/test_search_corpus.py -q`
- `uv run ruff check .`
- `pnpm workbench:typecheck`
- `pnpm workbench:test`
- `pnpm workbench:e2e --grep "Added date"`
- `pnpm docs:check` and `uv run pytest tests/architecture/test_documentation.py -q`

## Evidence

- Focused backend suites: 39 passed (browser search unit, SQL/Python equivalence, and
  corpus through the live API), including a non-UTC day-start boundary.
- Workbench: 1259 tests passed across 145 files; typecheck and production build passed.
- The `Added date` E2E passed.
- Ruff passed. Project mypy and the OpenAPI snapshot test remain red from the concurrent
  importance-tier migration (0057) in the working tree; neither failure is in this slice.
- `pnpm docs:check` passed. The documentation architecture test fails only on two
  concurrent slice/ADR summaries over the 200-character cap, not on this slice.
