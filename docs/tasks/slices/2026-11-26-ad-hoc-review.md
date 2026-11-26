---
title: "Ad-hoc Standard, Forced, and Cram review"
summary: "Replace browsing-triggered filtered sessions with a read-only Standard/Forced/Cram queue; Cram schedules only the first grade of a card per study day and keeps repeats practice-only."
status: "Delivered"
date: "2026-11-26"
adrs: "0204"
---

# Ad-hoc Standard, Forced, and Cram review

## Objective

Stop creating review sessions from Browser selection, the Browser row menu, Quick
Search Review, and query/tag Study Now. Keep the Session pane, Session History,
and Start Session launcher unchanged. Give the ad-hoc flows Standard, Forced, and
Cram modes, with Cram's schedule limited to the first grade of a card per study
day.

## Changes

- `POST /v1/review/queue` reads a scoped Standard/Forced/Cram queue and writes
  nothing. Standard reuses the due stream; Forced adds all learning not reviewed
  today, all due reviews, and all new cards without limits; Cram includes every
  active card in scope regardless of due or today's reviews.
- `POST /v1/reviews/cram` grades one Cram card. The first log for the card in the
  stored study day is authoritative and writes the normal FSRS log; later grades
  are practice-only and return the FSRS preview without writing.
- `POST /v1/reviews` accepts `bypass_limits` for Forced, only when
  `session_id` is null.
- The workbench adds `review.adHocRequested`, a pending-request handoff for a
  not-yet-mounted Review panel, and ad-hoc queue state. Standard/Forced reload
  after each grade; Cram keeps a local remaining list and offers **Cram again**.
- Browser menu and row menu, Quick Search (Enter Standard, Shift+Enter Forced,
  the context menu all three), and query/tag Study Now expose the three modes.
- No schema or migration change.

## Verification

- Backend: `tests/integration/sessions/test_ad_hoc_queue.py` and
  `tests/integration/reviews/test_cram.py`; existing stream and session suites;
  ruff and mypy.
- Workbench: `tests/adHocReview.test.ts`, updated browse/review/quick-search
  tests, typecheck, build.
- E2E: `e2e/ad-hoc-review.spec.ts`, plus updated
  `browse-interaction.spec.ts`, `quick-search.spec.ts`, and
  `decks-sidebar.spec.ts`.
- Contract: OpenAPI export, client generation/typecheck/test.
- Docs: `pnpm docs:generate`, `pnpm docs:check`, documentation test.
