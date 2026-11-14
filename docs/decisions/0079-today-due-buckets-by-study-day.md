---
title: "0079 — Today due buckets partition active cards by study day"
summary: "The Today section listed Due (is:due) and Overdue (prop:due<0) as separate buckets. They overlapped and used different card sets: is:due means available now…"
status: "Accepted"
date: "2026-11-05"
---

# 0079 — Today due buckets partition active cards by study day

- **Status:** Accepted
- **Date:** 2026-11-05
- **Amends:** ADR 0067 (Today buckets use query-scoped summaries).
- **Related:** ADR 0057, ADR 0076, `docs/architecture/workbench.md`.

## Context

The Today section listed Due (`is:due`) and Overdue (`prop:due<0`) as separate buckets.
They overlapped and used different card sets: `is:due` means *available now* (non-new,
due at or before now, not suspended or buried), while `prop:due<0` counted *any* card
whose due date had passed, including unstudied new cards, suspended cards, and buried
cards. A typical library showed a small Due count next to a large Overdue count that was
mostly new cards, which made the section misleading.

## Decision

- Replace the Today buckets with this order: **All due**, **Due today**, **Overdue**,
  **Added**, **Edited**, **Studied**.
- The due buckets partition active study cards by study day and use Browser queries:
  - All due: `prop:due<=0 -is:new -is:suspended -is:buried`
  - Due today: `prop:due=0 -is:new -is:suspended -is:buried`
  - Overdue: `prop:due<0 -is:new -is:suspended -is:buried`
- Active study cards exclude new, suspended, and buried cards, matching the card set a
  review session can claim. `All due = Due today + Overdue` exactly.
- Buckets use whole study days, not availability at the current instant: a card scheduled
  later today is already counted in Due today and All due. `is:due` keeps its existing
  "due now" meaning as a general search term.
- The counts endpoint keeps `today: dict[str, int]` but renames its keys to `all_due`,
  `due_today`, `overdue`, `added`, `edited`, and `studied`. The backend counts the same
  predicates from the user's study calendar, so the row counts match the filters.
- The All due row carries the tooltip "Due today + overdue". The section heading remains
  Today, and All due is the top row only: expanding the section or opening the app does
  not change the Overview scope.
- Added, Edited, and Studied keep their current two-study-day windows and queries.

## Consequences

- The Overdue count drops because unstudied new cards, suspended cards, and buried cards
  no longer count as overdue.
- No migration, scheduling change, or filtered-session change is needed: Overview query
  scopes and filtered sessions already accept arbitrary Browser queries.
- No OpenAPI snapshot or generated-client change is needed because `today` remains an
  untyped dictionary; the key rename is internal to the workbench and its tests.
- The three due rows share one multi-term query, so Alt-clicking a Today row in the Browse
  sidebar negates the whole bucket (parenthesized) rather than only its first term.
