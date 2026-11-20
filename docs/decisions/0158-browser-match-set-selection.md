---
title: "0158 — Browser whole-match selection"
summary: "Add Select all matching across pages within the existing 50/100/200-row table and 2,000-row fetch cap; row-scoped actions stay disabled."
status: "Accepted"
date: "2026-11-20"
---

# 0158 — Browser whole-match selection

- **Status:** Accepted
- **Date:** 2026-11-20
- **Amends:** 0036 (card browser; page-scoped Select all), 0080 (search settings; cards
  per page 50/100/200).
- **Related:** 0076 (SQL search path and maintained read model), 0141 (generated
  documentation), 0156 (unified transfer surface and its existing Search scope).

## Context

The Browser counts every match (`BrowserPageOut.total`) but returns one page. The page size
is a profile preference with options 50, 100, and 200 (default 100); the API itself accepts
up to 500, so the UI ceiling is a deliberate display choice rather than a contract limit.
Select all has always been page-scoped, and paging clears the selection. Users therefore
could not select, act on, or export a filtered block of 800 cards without loading them eight
rows at a time or changing the page size.

Two existing capabilities bound the problem. Transfer's **Search** and **Saved search**
scopes already resolve the whole match set server-side and are unbounded, but they are
note-granular and only understand the grammar. Browser actions, by contrast, depend on the
loaded `BrowserRow` objects for flags, suspension, burial, marked state, note identity, and
state-dependent menu labels. A selection that holds only card ids would force every action
to grow a server-side resolver, and the menu could no longer answer questions such as
"are all selected cards suspended?".

## Decision

### Page size stays capped

Keep the page-size options at **50 / 100 / 200** and the default at 100. The table is not
virtualised and every row is a real grid row, so raising the display ceiling would multiply
DOM nodes, JSON payload, retrievability work, and hover/drag handling. The API's 500 cap is
unchanged.

### One new selection mode

When `total > page.items.length`, the selection bar and the Edit menu offer **Select all N
matching**. Choosing it fetches the result through the existing
`GET /v1/browser/cards` endpoint in pages of 200 (the largest accepted page), from offset 0
to `total`, and stores the accumulated rows as the action selection. The table continues to
show one page. No API, client schema, database, or migration change is involved.

The whole-match selection is capped at **2,000 rows**. Above that the panel reports the
count and points to Transfer → Export → **Scope: Search**, which resolves the whole set
without loading it. The cap keeps the client's row payload and per-page retrievability work
bounded; it is not a statement about what can be exported.

### Selection semantics

- Actions operate on the whole set: flag, add/remove tags, change deck, mark, suspend,
  unsuspend, bury, reset, delete, review set, and both table exports. Note-level bulk
  requests are chunked at 500 ids; flag is already chunked at 500; per-card endpoints stay
  per-card.
- The pager preserves a whole-match selection. **Select none**, Escape, a search or pin
  change, a match-case change, a table refresh (`refreshToken`), or a reload drops it.
- A row click, row menu, or drag narrows the whole-match selection to that row before acting;
  row menus are row-scoped.
- Actions that need one visible row or the per-card reschedule dialog are disabled while a
  whole-match selection is active: Edit, card info, priority, retention, reschedule,
  reschedule from history, related notes, and editor-window commands. State-dependent
  labels (Suspend/Unsuspend, Bury/Unbury, Mark/Unmark, the shared flag) stay exact because
  the resolved rows carry their card state.
- Export keeps its existing scope contract: the selection is converted to note ids, so the
  notes table exports those notes and the cards table exports every card of those notes.
  Exact card-level export remains out of scope.

### Documentation correction

The Browse help previously said the browser always loads 100 cards per page. It now states
the 50/100/200 setting, the default, and the whole-match behaviour. The architecture
description and ADR 0036's page-scoped selection clause are amended in the same slice.

## Consequences

- No schema, API, OpenAPI, generated-client, or migration change. The existing browser
  endpoint supplies both the count and the pages.
- Memory and request count are bounded by the 2,000-row cap; a silent unbounded fetch is
  prevented. Sets larger than the cap keep the unbounded Transfer Search path.
- Per-card actions (suspend, bury, reset, delete, mark) issue one request per row and are
  slower than the chunked flag/tag/deck paths; the panel stays busy and reports one result.
- Note-level bulk paths split at 500 ids. A failure after an earlier chunk has applied
  leaves those changes in place; the panel surfaces the error rather than claiming a
  complete result.
- Hidden rows carry full row state, so flags, suspension, burial, and marked state remain
  correct for the whole selection; this is why an ids-only endpoint was not used.
- The 2,000-row cap is a product limit, not an API contract. Raising it later needs either
  table virtualisation, a server-side selection resolver, or both, and a new ADR.
- A library refresh invalidates a resolved match set by design; the user reselects against
  the new result rather than acting on a stale set.
- Tests: the menu model covers the new action and disabled row-scoped items; the Browse
  pager Playwright spec covers selecting 120 synthetic rows across three pages while the
  table remains on one page and the pager preserves the selection.
