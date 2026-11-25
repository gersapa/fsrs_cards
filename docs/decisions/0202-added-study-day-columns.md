---
title: "0202 — Added and Edited columns show the study day"
summary: "Expose created_day/updated_day in BrowserRowOut and render them in the Added and Edited columns and card facts, so the cell matches the date filter under any viewer timezone."
status: "Accepted"
date: "2026-11-25"
---

# 0202 — Added and Edited columns show the study day

- **Status:** Accepted
- **Date:** 2026-11-25
- **Related:** 0036 (card browser), 0076 (search read model), 0201 (Added filter row).

## Context

The absolute Added filter compares the **study day** the backend derives with the user's
study calendar. The Added and Edited columns formatted `created_at`/`updated_at` with the
viewer's OS timezone. When those differ from the study calendar — for example a UTC study
calendar and a UTC-5 browser — a card created at 04:55 UTC showed **Nov 23, 11:55 PM**
locally while its study day was Nov 24. A `22–23` filter correctly excluded it, but the
column made the filter look wrong.

The repository rule is that the study day is authoritative and is never re-derived in the
frontend or SQL. The fix must therefore bring the display to the study day, not move the
filter to the viewer's timezone.

## Decision

- **Expose the days.** `BrowserRowOut` gains `created_day` and `updated_day` (ISO dates,
  already computed on `BrowserRow`). The response change is additive; there is no schema
  migration.
- **Render the days.** The Browse **Added** and **Edited** columns and the card facts
  dialog show the study day (`Nov 24, 2026`) instead of a local timestamp. The date is
  formatted without a timezone shift.
- **Fallback.** If an older API response omits the day fields, the UI keeps the previous
  timestamp display, so mixed versions still render.
- **OpenAPI.** The additive response fields are exported and the generated client is
  regenerated. No route, request, or schema change.
- **N-day windows.** `added:N`, `edited:N`, and `rated:N` count today as day one (ADR
  0201), and the Today buckets therefore cover today only.

## Consequences

- The Added and Edited cells now match the date filters exactly for any viewer timezone.
- Changing the study calendar in Settings changes both the filter and the displayed day,
  because both use the same derived study day.
- Exact local times are no longer shown for these two columns; the study day is the
  browsing key. Other timestamp cells are unchanged.
- Sorting continues to use the stored UTC instants, so the ordering is unaffected.
