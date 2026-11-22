---
title: "One-step review undo"
summary: "Let the reviewer undo its latest grade: restore the card exactly, remove the review everywhere, return the session item, reset the presentation, and reverse an automatic leech side effect (schema 46)."
status: "Delivered"
date: "2026-11-20"
adrs: "0164"
schema: "46"
---

# One-step review undo

## Objective

Give the reviewer a one-step undo for a misclicked rating, matching the card-actions menu's
existing action model. The undone review must disappear from every scope that reads review
logs, not linger as a correction that statistics and the optimizer still count.

## Requirement IDs / ADRs

ADR 0164. Adds REQ-SESS-015 to the product brief. Amends 0018 (daily allowances), 0027
(leeches), and 0028 (review card actions). Related: 0005 (fsrs-core boundary), 0045 (sets
and reconciliation), 0152 (Recycle Bin purge).

## In scope

- `POST /v1/reviews/{log_id}/undo`, returning the restored card and the session state.
- One transaction that restores the card from the log's before-state plus an internal
  `review_undo_snapshots` row (`due_before`, `last_review_before`, leech action), returns
  the session item to `planned`, resets linked presentations to unanswered, and deletes the
  log.
- Session rules: stream reviews, active and paused sessions, and a session that completed
  with this review when no other session is active and no newer session exists. A manually
  ended, abandoned, or deleted session refuses, as does a review whose session has been
  superseded by any newer session.
- Guards: only the card's latest review, only while the card still matches the log's
  after-state, and only when the snapshot exists.
- Automatic leech reversal: suspend only while the suspension is still the leech one; the
  `leech` tag only when the review added it (`tag_present` leaves it).
- Workbench: **Undo grade** in the Card tab with the latest rating as a hint, repeated in the
  Review header when no card is on screen, a fresh question side on the restored card, reset
  timer and presentation, and a `review.undone` event that refreshes statistics, browse
  counts, deck summaries, and Today.
- Schema 46 migration, OpenAPI snapshot, generated client, backend service and HTTP tests,
  Vitest model tests, architecture docs, ADR, roadmap, and this record.

## Out of scope

- An undo stack, undoing a superseded review, or editing a rating in place.
- Undoing after the app restarts or from the Browser/history.
- Clearing a plan's stale marker after undoing an ahead/filtered review; the marker stays.
- Preserving the removed review in an audit or undo-history table.

## Verification

- `pnpm ci:backend` (ruff, mypy, full pytest) on the combined tree.
- `pnpm ci:frontend` (client typecheck/tests, workbench typecheck/tests/build).
- Disposable Alembic `upgrade head → downgrade base → upgrade head`.
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`.
- `uv run pytest tests/architecture/test_documentation.py -q` and `pnpm docs:check`.

## Notes

The log remains the authority for the before-state; the snapshot adds only what the log does
not carry. Undo never calls FSRS scheduling or optimization code. It removes the log row, so
the daily allowance returns automatically and the optimizer, retention statistics, history,
and `.fsz` exports no longer see the review. A future synchronization layer must treat the
removal as a deletion tombstone (ADR 0164).

## Addendum (2026-11-22): deterministic "latest review"

A full-suite run on Windows exposed a timestamp tie. Two reviews of one card can share a
review instant at the clock's granularity, and `list_for_card` ordered only by `review_time`
then the random log id, so undo could refuse the genuinely latest grade and card history
order was unstable. `fsrs-core`'s own replay and the export already sort by
`(review_time, sequence)`; the app's reader was the outlier.

The card's append order is authoritative. `sequence` is stamped from `card.reps` when the
review is written and restored by undo, so undo now treats `card.reps == log.sequence + 1`
as "latest" without consulting the clock. Every review-log reader now uses one rule,
`(review_time, sequence, log_id)`, through `fsrs_adapter/review_order.py`: card and user
lists, statistics, planning, and both library and archive exports. The list cursors resolve
the boundary log's
`sequence`, so same-instant pagination neither skips nor repeats a review. An architecture
test rejects a local SQL order or Python sort that omits the shared rule. New tests cover
two reviews at one instant, the descending cursor, and cross-card user pagination. No
schema, API, or migration change; existing libraries need no repair.
