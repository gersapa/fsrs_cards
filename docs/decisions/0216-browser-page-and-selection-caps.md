---
title: "0216 — Larger Browser pages, match sets, and drag confirmation thresholds"
summary: "Cards per page grows to 50/100/200/400/1000 (default 400), the browser endpoint accepts 1,000 rows per request, Select all matching reaches 5,000, and drag confirmation defaults to 50 (1–2,000)."
status: "Accepted"
date: "2026-11-29"
---

# 0216 — Larger Browser pages, match sets, and drag confirmation thresholds

- **Status:** Accepted
- **Date:** 2026-11-29
- **Amends:** 0036 (browser endpoint limit 1–500), 0080 (cards per page 50/100/200,
  default 100), 0158 (whole-match cap 2,000), 0065 (drag confirmation threshold).
- **Related:** 0214 (a drag applies the whole-match selection), 0084 (table paging).

## Context

The Browser's display ceiling was 200 rows and **Select all N matching** stopped at 2,000,
both chosen while the table was deliberately not virtualised. The owner wants to browse and
act on much larger filtered sets without leaving the Browser, so the display ceiling needs
to reach 1,000 rows, the match set 5,000, and the default page needs to cover a typical
filtered block. The confirmed drag threshold of 10 cards also prompts far too often at
those sizes.

The API capped `/v1/browser/cards` at 500 rows per request, so a 1,000-row page required a
contract change as well as a UI change. The whole-match resolver keeps fetching 200 rows per
request; only the display page needed the larger ceiling.

## Decision

- **Cards per page: 50, 100, 200, 400, or 1000, default 400.** Existing saved choices
  remain valid; an unrecognized or out-of-range stored value normalizes to 400.
- **`/v1/browser/cards` accepts `limit` 1–1,000** (default unchanged at 100). The service
  clamp (`BROWSER_MAX_LIMIT`) rises from 500 to 1,000. The OpenAPI snapshot and generated
  client are regenerated.
- **Select all N matching resolves up to 5,000 rows.** It still fetches 200 rows per
  request and still leaves the table on one page.
- **Drag confirmation threshold: 1–2,000 cards, default 50.** Deck moves still ask by
  default; tag and flag confirmations stay off until enabled.
- No schema, migration, or persistence change: page size, the match set, and the drag
  threshold remain profile-local UI state.

## Consequences

- The table renders up to 1,000 real rows without virtualisation, and the endpoint
  computes retrievability for each requested row, so the largest page is materially heavier
  to load and paint than 200 rows. The default of 400 keeps the ordinary case moderate.
- A 5,000-row match set stays in panel state and drag payloads can carry up to 5,000 card
  ids and 5,000 note ids; bulk requests and undo/redo split at 500 ids, so one drop can
  issue up to ten requests per kind under one busy state.
- Sets above 5,000 still use Transfer → Export → **Search**, which remains unbounded.
- The 1,000-row API limit is a contract value: raising it again is a new ADR plus a
  regenerated snapshot and client.
- Tests: search-preference normalization and drag-confirmation unit tests cover the new
  defaults and ranges; the Settings Playwright case expects the 400 default; the browser
  API and OpenAPI snapshot suites pass with the new limit.
