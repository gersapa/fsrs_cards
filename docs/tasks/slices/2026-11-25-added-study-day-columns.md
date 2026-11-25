---
title: "Added study-day columns"
summary: "Show created_day/updated_day in the Added and Edited Browse columns and card facts so the displayed date matches the date filter."
status: "Delivered"
date: "2026-11-25"
adrs: "0202"
---

# Added study-day columns

## Objective

Make the Added and Edited Browse cells agree with the date filters. The filters use the
user's study day; the columns previously used the viewer's local timezone, so a card could
display Nov 23 while its study day — and the `22–23` filter — treated it as Nov 24.

## Requirement IDs / ADRs

ADR 0202. Builds on ADRs 0036 (browser), 0076 (search read model), and 0201 (Added filter
row).

## In scope

- Add `created_day` and `updated_day` to `BrowserRowOut` and populate them from the
  browser row.
- Render those days in the Added and Edited cells and the card facts dialog.
- Keep a timestamp fallback for responses without the day fields.
- Regenerate the OpenAPI snapshot and client.

## Out of scope

- Changing the study calendar or timezone settings.
- Changing the Due, Last review, or First review cells.
- Any database schema or migration change.

## Acceptance criteria

- With a UTC study calendar and a UTC-5 viewer, a card created at 04:55 UTC shows Nov 24
  in Added, and `prop:added_day=2026-11-24` matches it.
- `created_day`/`updated_day` are present in `GET /v1/browser/cards` and equal the study
  days.
- The OpenAPI snapshot and generated client include the new fields and remain current.
- Existing sorting and date filters are unchanged.

## Verification

- `uv run pytest tests/integration/content/test_browser_api.py tests/test_openapi_snapshot.py -q`
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`
- `pnpm workbench:typecheck`
- `pnpm workbench:test -- --run tests/browse.test.ts`
- `pnpm docs:check`
