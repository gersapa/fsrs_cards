---
title: "0262 — Same-day Skip card"
summary: "Skip defers a card in today's queue until N other reviews are graded today, using a user-scoped card_skips row that expires next study day and leaves FSRS state and review logs untouched; schema 72."
status: "Accepted"
date: "2026-12-15"
---

# 0262 — Same-day Skip card

- **Status:** Accepted
- **Date:** 2026-12-15
- **Related:** ADR 0045 (sessionless review stream), ADR 0087 (review due for the
  whole study day), ADR 0172 (card burials), ADR 0091 (event bus).

## Context

Review needs a middle delay between **Bury card**, which hides a card until the
next study day, and **Reschedule**, which permanently changes its due day. A
learner who recognizes a card but wants to see it near the end of today's
session had no order-only action. Bury is day-long; reschedule changes scheduler
state and is recorded as a schedule change.

## Decision

### Order-only, same-day deferral

**Skip…** on the Review card actions **Card** tab asks for a count of other
cards to grade first (whole number 1–1000, default 10). Choosing it does not
grade the card, write a review log, or change any FSRS field (`state`, `step`,
`due`, `stability`, `difficulty`, `reps`, `lapses`). The card is hidden from
today's review queues until at least `count` further reviews have been graded
today.

`card_skips` stores one row per `(user_id, card_id)`:

- `study_day` — ISO study day the skip belongs to;
- `after_grade_count` — the threshold `reviews graded today + count` captured
  when the skip was made;
- `created_at`.

A row only hides its card when `study_day` equals the current study day and the
user's `review_logs` count for that day is below `after_grade_count`, so undo or
day rollover needs no cleanup work. If the learner never reaches the threshold
today, the card simply keeps its original due date and is due normally later.
Skipping again replaces the row with a new threshold. Reset to new and
Reschedule clear the row, as they do for burials.

### Queues and sessions

- The sessionless stream (standard and forced modes) drops currently skipped
  candidates before ordering and counting.
- An active session keeps its materialized item `planned`; `SessionState.next_item`
  skips planned cards that are currently deferred, and a grade that crosses the
  threshold makes them eligible on the next state read. The skip action never
  marks the item `skipped`, so progress and the session membership stay intact.
- Cram holds a local queue and is disabled for Skip; the past-card peek menu
  disables it because skip applies to the live review card.

### API and UI

`POST /v1/cards/{card_id}/skip` with `{"count": n}` validates 1–1000 and returns
`204`. The Review card actions menu adds **Skip…** with **S** as the menu-only
access key (alongside U, B, R), opening a small dialog that explains the effect
and validates the count. `card_skips` is included in full `.fsz` archives and
cleaned with card side rows in the Recycle Bin.

Migration `0075_card_skips` adds the table and bumps the schema to 72.
