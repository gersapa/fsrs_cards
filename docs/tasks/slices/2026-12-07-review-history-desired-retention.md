---
title: "Review history shows desired retention"
summary: "Every reviewed row shows the desired retention stored on its log, the Next row shows the card's current setting, and Browse's RI heading becomes DR."
status: "Delivered"
date: "2026-12-07"
adrs: "—"
---

# Review history shows desired retention

## Objective

A jump in a review interval is often the result of changing desired retention, but the
history dialog showed only the resulting interval. Review logs already store the
`effective_desired_retention` and `retention_source` used for each review, so the dialog
now renders them instead of leaving the cause invisible.

## Changes

- **History contract:** `ReviewLogOut` exposes `effective_desired_retention` and
  `retention_source`; `ReviewHistoryRowOut` inherits both. The columns already exist on
  `review_logs`, so there is no migration.
- **Review history dialog:** a new **DR** column sits immediately before **Grade**.
  Reviewed rows show the value stored with that review; the pinned **Next** row shows the
  card's current effective retention from `GET /v1/cards/{card_id}/retention`. Hovering
  names the source (card override, deck override, or preset default), and the existing
  **Ret** header now explains that it is retrievability, not a setting. Dates render in the
  fixed-width `yyyy.mm.dd` form so the times align; the date stays primary, the time is
  muted, and a `Future` placeholder keeps the accent, with a gap instead of a separator.
  The **Date Time** header mirrors the two-part cell, and fixed column widths (59rem total)
  keep the table from shifting between cards; a narrow dialog scrolls horizontally.
- **Standardized heading:** Browse's **RI** heading becomes **DR**; retrievability keeps
  **Ret** in both surfaces, with the full names unchanged in tooltips and the column
  chooser.
- **Contract:** the OpenAPI snapshot and generated client are regenerated. No schema,
  migration, scheduler, or sibling-library change.

## Verification

- Backend history integration tests, including a review at 90% followed by a card override
  to 85% and another review, proving per-log storage.
- Workbench helper tests for the percent formatter and source labels.
- OpenAPI snapshot, generated client, typecheck, documentation, and both CI gates.
