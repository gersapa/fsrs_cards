---
title: "Browse whole-match selection"
summary: "Add Select all matching across pages within the 50/100/200-row table, with a 2,000-row fetch cap, whole-set actions, and corrected page-size help."
status: "Delivered"
date: "2026-11-20"
adrs: "0158"
---

# Browse whole-match selection

## Objective

Let the Browser select every card matching the current search without raising the table's
page-size ceiling, so a filtered block of e.g. 800 cards can be flagged, tagged, moved,
suspended, reset, deleted, reviewed, or exported from one action.

## Requirement IDs / ADRs

ADR 0158. Amends ADR 0036 (page-scoped selection) and ADR 0080 (cards-per-page options).

## In scope

- **Select all N matching** in the selection bar and Edit menu when the result exceeds the
  visible page.
- Resolve the match set by paging the existing `/v1/browser/cards` endpoint at 200 rows per
  request, capped at 2,000 rows.
- Store the resolved rows as the action selection so flags, suspension, burial, marked
  state, note identity, and menu state remain correct.
- Keep 50/100/200 page sizes and the 100 default unchanged.
- Pager preserves the match selection; row click, row menu, and drag narrow it; search,
  match-case, refresh, reload, and Select none clear it.
- Disable row-scoped actions (edit, card info, priority, retention, reschedule, related)
  for a whole-match selection and add conservative menu labels.
- Chunk note-level bulk requests at 500 ids for match selections.
- Correct the Browse help's stale "100 cards per page" statement and document the feature
  in the workbench architecture and ADR 0158.

## Out of scope

- Raising the page-size options above 200 or changing the API's 500-row cap.
- Table virtualisation.
- A server-side ids-only selection endpoint or query-scoped bulk endpoints.
- Exact card-level export; export remains note-granular.
- Selecting more than 2,000 rows in the Browser; larger sets use Transfer's Search scope.

## Acceptance criteria

- A result with 240 cards and 100 per page offers **Select all 240 matching**; choosing it
  selects all 240 while the table still shows `1–100 of 240`.
- The selection bar reads `All 240 matching cards selected`, and the pager keeps that
  selection across pages.
- Actions use the whole set: flag, tags, deck, mark, suspend, bury, reset, delete, review,
  and export.
- Row-scoped actions are disabled and a right-click narrows the selection to its row.
- Search changes, Select none, Escape, and a table refresh clear the whole-match selection.
- A result above 2,000 reports the limit and points to Transfer → Export → Search.
- The page-size options remain 50/100/200 with a 100 default.
- Typecheck, targeted Vitest, build, the pager Playwright spec, and documentation checks
  pass.

## Verification

- `pnpm workbench:typecheck`
- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/browseMenuModel.test.ts`
- `pnpm workbench:test`
- `pnpm workbench:build`
- `pnpm workbench:e2e -- browse-pager.spec.ts`
- `pnpm docs:generate && pnpm docs:check`
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`

## Evidence

- `pnpm workbench:typecheck` — passed.
- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/browseMenuModel.test.ts
  tests/browseInteraction.test.ts` — 33 passed (2 files).
- `pnpm workbench:test` — 966 passed across 120 files.
- `pnpm workbench:build` — passed (the existing large-chunk warning remains).
- `cd apps/workbench && pnpm exec playwright test e2e/browse-pager.spec.ts` — 2 passed,
  including the new 120-row / 3-page match-selection case.
- `pnpm docs:generate` and `pnpm docs:check` — current.
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py
  tests/architecture/test_ownership.py -q` — 17 passed.
- An incidental full E2E invocation (`pnpm workbench:e2e -- browse-pager.spec.ts` passed
  `--` through and ran all specs) finished 299 passed with 3 failures: the new spec's
  pager locator (fixed, then passed in the targeted run) and two unrelated specs
  (`decks-sidebar.spec.ts` Study Mode Exam, `quick-search.spec.ts` meaning review). Those
  two were not re-run after the targeted spec pass; they are recorded as unverified here.
- Not run: `pnpm ci:frontend`, `pnpm ci:backend`, the full E2E suite, desktop checks, and
  PostgreSQL. No backend, API, OpenAPI, client-generated, migration, or schema file changed.
