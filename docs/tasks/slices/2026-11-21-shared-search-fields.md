---
title: "Shared search fields"
summary: "Use one shared grammar + meaning search field component in Browse and Quick Search; Quick Search stays an always-live launcher, and the fields stretch to the available width."
status: "Delivered"
date: "2026-11-21"
adrs: "0168"
---

# Shared search fields

## Objective

Remove the accidental drift between Browse's and Quick Search's search bars while keeping
their intentional surface differences: Browse is a workspace, Quick Search is a launcher.

## Requirement IDs / ADRs

ADR 0168. Builds on ADR 0099 (search layers and Quick Search) and ADR 0167 (Browse filter
row builder).

## In scope

- `shell/SearchFields.tsx` with the grammar input, meaning field and sparkle, **Aa**,
  **Clear**, and the `?` guide.
- Browse supplies Go, Live, Pin, and Filter through slots; the draggable grammar/meaning
  divider remains a Browse-only separator.
- Quick Search uses the shared row with no surface controls: always live, Enter-to-review,
  no filter rows, pin, saved searches, or table chrome.
- Shared labels, placeholders, match case, parsing, and semantic behavior.
- The shared row and the Browse form grow into the available width instead of capping at
  1040px; fields wrap on narrow panes.
- Quick Search has no vertical gap under the search row; **Show more** appears only when
  more results exist, and **Open in Browser** is always available when a search is active.
- The Browse search status is visible: previous rows dim while a new request runs, the card
  count reads **Searching…**, and a changed query with Live off reads **Press Enter to
  search**.
- The Browse sidebar's narrowing input reads **Filter tree…**.
- Updated architecture, help, ADR, roadmap, and slice records.

## Out of scope

- Adding Go/Live/Pin/Filter or saved searches to Quick Search.
- Changing the search grammar or semantic ranking.
- Any backend, schema, API, OpenAPI, or generated-client change.

## Acceptance criteria

- Browse and Quick Search render the same grammar and meaning fields, Aa, Clear, and Help.
- Browse keeps Go, Live, Pin, and Filter; Quick Search has none of those.
- Quick Search remains always live and Enter reviews the focused card.
- The search fields use the toolbar's available width and still wrap cleanly when narrow.
- Quick Search has no empty gap under the fields; Open in Browser is present even when all
  results fit; Show more is present only when more results exist.
- A pending Browse search is visible: dimmed previous rows and **Searching…**; with Live
  off, an uncommitted field change reads **Press Enter to search**.
- The Browse sidebar input says **Filter tree…**.
- The Quick Search hover preview's right edge still matches the search row.
- Existing Browse and Quick Search E2E suites pass.

## Verification

- `pnpm workbench:typecheck`, `pnpm workbench:test`, `pnpm workbench:build`
- `pnpm e2e e2e/quick-search.spec.ts`
- `pnpm e2e e2e/browse-search.spec.ts e2e/browse-element-filter.spec.ts`
- `pnpm docs:check`
