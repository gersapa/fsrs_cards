---
title: "Review history shows the interval behind each repetition"
summary: "Reviewed history rows show the interval the previous review scheduled (sub-day steps in minutes or hours); Next keeps the pending interval and the Review panel lists agree."
status: "Delivered"
date: "2026-12-06"
adrs: "—"
---

# Review history shows the interval behind each repetition

## Objective

An interval is a due date for the next repetition, so it belongs on the row of the
repetition it schedules. Reviewed history rows now show the interval the previous review
scheduled — the interval the card was on when this repetition happened — instead of the
interval that review assigned to the following repetition. The synthetic **Next** row
keeps showing the interval the last review scheduled, which owns its due.

The reported card made the old pairing visible: row No 4 (12-07 02:58) showed `Int 58`
although the 4-day interval on No 3 put it on the 12-06 study day. It now shows `4 days`,
and **Next** shows the 58 days the card is waiting on.

## Changes

- **Read model:** `ReviewHistoryRow` and `ReviewHistoryRowOut` gain
  `previous_scheduled_interval_seconds`, the interval the previous review scheduled for
  this repetition. It is `null` on a card's first repetition and on the first repetition
  after a reset, when no earlier interval owns the due date. `history_rows` computes it
  over the full ascending history before slicing, so the oldest row of a 200-row page
  still has its true predecessor. The review log, `NextReviewOut`, scheduling, statistics,
  import/export, and the database are unchanged.
- **Workbench:** the shared seconds formatter renders `10m`, `4.2h`, or `4 days`; the
  reviewed dialog cell uses the new field, and the `Int` header carries a tooltip. The
  Review panel's stats-sidebar **Card history** and Card info **Recent reviews** lists use
  the same value, so every surface agrees.
- **Contract:** the OpenAPI snapshot and generated API client are regenerated; the new
  field is additive and required-nullable.
- **Docs:** the review help and workbench-session architecture text describe the new
  column semantics and the reset dash.

## Compatibility

The change is display-only and additive. Existing response fields keep their meaning, no
client must adopt the new field, and `Next` is unchanged. No migration, no schema version
change, and no write path is affected.

## Verification

- `cd apps/api && uv run pytest tests/integration/reviews/test_card_history.py -q` —
  covers the first-row null, the predecessor value, the 200-row page boundary, and the
  post-reset null.
- `pnpm openapi:export` → `pnpm client:generate` → `pnpm client:typecheck` →
  `pnpm client:test`; `cd apps/api && uv run pytest tests/test_openapi_snapshot.py -q`.
- `pnpm workbench:typecheck`; targeted `reviewHistory`, `registry`, and `panelImports`
  Vitest files; `pnpm workbench:build`.
- `pnpm docs:generate`, `pnpm docs:check`, and
  `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`.
- `pnpm ci:backend` and `pnpm ci:frontend` as the integration gate.

## Follow-ups

No actual-elapsed column was added; the displayed value is the scheduled interval, not
the measured wait. Reschedules still move **Date@Time** without changing **Int**.
