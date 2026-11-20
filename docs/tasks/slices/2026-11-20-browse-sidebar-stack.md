---
title: "Browse filter sidebar stack and full tree"
summary: "Remove the tag-tree cap, make the Browse sidebar a single-scroll accordion with sticky headers, and add collapse-all to both sidebars."
status: "Delivered"
date: "2026-11-20"
adrs: "0159"
---

# Browse filter sidebar stack and full tree

## Objective

Make the Browser's filter tree reach the whole collection and make its sections a
single-scroll accordion: natural-height content, one scrollbar for the whole stack,
sticky section headers, remembered collapse, and Collapse All / Expand All in both
sidebars.

## Requirement IDs / ADRs

ADR 0159. Amends ADR 0036 (browser), ADR 0094 (header click and reset icon), and ADR
0102 (all-collapsed sections).

## In scope

- Remove the Browse `visibleTags.slice(0, 300)` cap; the Tags tree always covers the
  whole filtered collection.
- Optimize `buildTagTree`: per-level index, one sort per level.
- Flatten and memoize Browser tag rows with stable callbacks so facet clicks do not
  re-render the whole tree.
- Browser filter sidebar: one scroll container below the fixed search row, natural-height
  sections, sticky opaque headers, persisted expanded state, and an all-collapsed state.
  Remove Browser section fractions and splitters; the Decks sidebar keeps its resizable
  stack.
- Browser header click toggles; a small reset icon clears the typed and pinned filter.
- Collapse All / Expand All in the Browser View menu and a compact control above the
  stack.
- Decks sidebar: Collapse all / Expand all menu items; allow and persist an
  all-collapsed stack.
- Update help, architecture, ADR, and E2E coverage.

## Out of scope

- Table virtualisation and any backend/API/schema change.
- Changing the page-size, whole-match selection, or search semantics.
- Removing caps that do not exist: decks and note types already render the full list.
- Changing the primary sidebar's section ids, storage key, layout, or splitters.

## Acceptance criteria

- Every tag beyond the old 300 limit appears in the Browser tree; a parent's count
  includes all its descendants.
- Selecting, hovering, or typing elsewhere does not re-render the full tag tree.
- Section bodies have natural height; only the filter stack scrolls, with one scrollbar.
- Section headers are sticky with an opaque background while content scrolls underneath.
- Section header click toggles; chevron also toggles; the reset icon clears search and
  pin; the reset icon is disabled when there is nothing to clear.
- Collapse All collapses every section and persists across reload; Expand All reopens
  every section.
- The Decks sidebar deck options menu collapses/expands all four sections and persists
  an all-collapsed state.
- Typecheck, unit suite, build, targeted Browser/Decks Playwright specs, and docs checks
  pass.

## Verification

- `pnpm workbench:typecheck`
- `pnpm workbench:test`
- `pnpm workbench:build`
- `cd apps/workbench && pnpm exec playwright test e2e/browse-*.spec.ts`
- `cd apps/workbench && pnpm exec playwright test e2e/decks-sidebar.spec.ts e2e/decks-tree.spec.ts e2e/overview.spec.ts e2e/shell-boot.spec.ts e2e/notes-authoring.spec.ts`
- `pnpm docs:generate && pnpm docs:check`
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`

## Known limit

The Browser tag tree is not virtualized. The first expansion of a very large tag tree still
renders every visible row, but selection and filtering no longer re-render the whole tree
(memoized rows, stable callbacks, collapsed branches not rendered). Virtualization remains
the next escalation if a 10k-tag library still feels slow.

## Evidence

- `pnpm workbench:typecheck` — passed.
- `pnpm workbench:test` — the full suite passed (1010 tests across 122 files at the time
  of the run), including the simplified browser accordion units and expanded tag-tree
  units.
- `pnpm workbench:build` — passed (the existing large-chunk warning remains).
- `cd apps/workbench && pnpm exec playwright test e2e/browse-*.spec.ts` — 54 passed,
  covering the single-scroll stack, sticky headers, header toggle/reset, collapse-all
  persistence, the uncapped Tags tree, search, drag, menu, pager, semantic, and editor
  flows.
- `cd apps/workbench && pnpm exec playwright test e2e/decks-sidebar.spec.ts
  e2e/decks-tree.spec.ts e2e/overview.spec.ts e2e/shell-boot.spec.ts
  e2e/notes-authoring.spec.ts` — 31 passed (8 Decks sidebar + 23 adjacent specs),
  including the Decks Collapse all / Expand all menu path; the Decks resizable stack is
  unchanged.
- `pnpm docs:generate` and `pnpm docs:check` — current.
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py
  tests/architecture/test_ownership.py -q` — 17 passed.
- Initial E2E runs exposed two stale locators from the old title-click reset and the
  five-header assumption; both were updated, and the suites above pass.
- Not run: `pnpm ci:frontend`, `pnpm ci:backend`, the full E2E suite, desktop checks, and
  PostgreSQL. No backend, API, OpenAPI, generated-client, schema, or migration file
  changed.
