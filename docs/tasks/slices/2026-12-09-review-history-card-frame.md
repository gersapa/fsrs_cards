---
title: "Card frame dates in Review history"
summary: "The review-history header shows when the card was added, when its note was last edited, and its first and last review study days."
status: "Delivered"
date: "2026-12-09"
adrs: "—"
schema: ""
---

# Card frame dates in Review history

## Objective

The repetition table answers what happened at each review, but it did not show the
card's frame: when the card was added, when its content last changed, when study
began, and when it last moved. Those four facts already exist in the browser
projection, so the history dialog now shows them in one compact strip above the
table instead of sending the learner to Card info.

## Changes

- **Next-review contract:** `NextReviewOut` gains a required-but-nullable
  `frame: CardFrameOut` with `added_day`, `edited_day`, `first_review_day`, and
  `last_review_day`. Added and edited are the note's study days, converted with the
  card's study calendar; first and last review are the stored
  `review_logs.study_day` values. The dialog already loads this endpoint, so there is
  no new request or client method.
- **Review history dialog:** the header is a column. Below the title/subtitle row, a
  card-timeline strip shows **Added**, **Edited**, **First review**, and **Last
  review** in the same fixed-width `yyyy.mm.dd` form as the date column. A divider
  separates the content pair from the study pair; missing review dates read `—`; the
  strip stays above the scrolling table and wraps on a narrow dialog. Card info
  keeps the full record.
- **Soft-deleted cards:** the browser projection is live-only, so a missing
  projection yields `frame: null` and the strip shows dashes. The endpoint keeps its
  current 200 behavior.
- **Contract:** the OpenAPI snapshot and generated client are regenerated. No schema,
  migration, scheduler, presets, or sibling-library change.

## Verification

- Backend history tests cover a new card, a reviewed card whose first/last frame days
  match the history rows, and a soft-deleted card with no frame.
- Workbench formatter tests cover `YYYY-MM-DD` to `yyyy.mm.dd`, null, and malformed
  values.
- The review-history E2E opens the dialog with Alt+H, asserts the four labels, four
  dotted dates, and the existing Next row.
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`, and
  `pnpm client:test` pass; `pnpm workbench:typecheck`, `pnpm workbench:test`,
  `pnpm workbench:build`, and the targeted E2E pass; the documentation tests pass.
