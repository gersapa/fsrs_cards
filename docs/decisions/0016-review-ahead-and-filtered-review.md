---
title: "0016 — Review ahead and filtered review"
summary: "Learners need to review before the due date when the queue is empty, before an absence, or to cover a chosen topic. These are real reviews, not previews: they…"
status: "Accepted"
date: "2026-10-31"
---

# 0016 — Review ahead and filtered review

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

Learners need to review before the due date when the queue is empty, before an absence, or
to cover a chosen topic. These are real reviews, not previews: they change FSRS state and
create review logs. They must not consume the normal daily allowance.

## Decision

### Review ahead

- Eligible cards are **REVIEW-state only**; overdue cards are excluded because they belong
  to the normal queue.
- Scope is the **current session scope**. A user who declines can start a separate ahead
  session.
- Horizon: `now < due < end_of_local_day(today + N)` in the user’s timezone, independent
  of `day_start_hour`; N ≥ 1, and N=1 means through the end of tomorrow.
- Ordering: earliest due first, priority within the same due day. In a weighted session,
  select ahead cards by deck allocation first, then order the selected set by earliest due.
- The target count is optional; when omitted, all cards in the horizon are eligible and a
  coverage report is shown. The session has no hard stop in plain-ahead mode; weighted-ahead
  is capped by the weighted target. The user can stop at any time.
- The end-of-queue prompt is **off by default** and configurable. Entry points are the
  session-start action, the queue-empty screen, and a browser/filter action.
- Ahead inherits the session’s scope, priority, randomization, and weighted settings.
  Randomization is limited to the same due day; the exploration quota is off by default.
- A warning is visible by default and configurable off. Reviewing early can change future
  intervals.
- Ahead is a **mode**, not a session kind. Items are tagged `ahead` at item level.
- If the learner stops early, unreviewed ahead items are recomputed from the stored scope,
  seed, and clock snapshot; the horizon moves with `now`.

### Filtered review

- Starts a **new session** and ends the current one (`abandoned`); already-reviewed items
  remain saved.
- Matches every card in the filter scope except soft-deleted or suspended cards. New cards
  are **skipped by default** with an explicit “include new cards” toggle; learning/relearning
  are included.
- Full coverage: all matches are eligible, with no hard budget. Show the count up front and
  warn when large; the user can stop anytime.
- Bypasses daily limits; the logs are real and tagged `filtered`.
- Uses the normal session ordering policy. A filtered session is one-off; its filter can be
  saved as a group for later use.
- Shares one versioned filter grammar with dynamic groups.

### Daily accounting and plan interaction

- Ahead/filtered logs are excluded from normal daily allowances at the claim level
  (ADR 0018), not only in the queue.
- A filtered item always marks an active exam plan stale. An ahead item marks it stale when
  the card is outside plan scope or its original due day differs from the planned day
  (ADR 0019).

## Consequences

- Ahead/filtered logs still enter statistics, reschedule replay, and exam capacity evidence.
- `original_due` is stored on the session item because the review log records today’s study
  day, not the original due day.
- The UI must distinguish “review ahead” from “review now by filter,” even though both
  create real reviews.
