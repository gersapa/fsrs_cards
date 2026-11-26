---
title: "0204 — Ad-hoc Standard, Forced, and Cram review"
summary: "Browsing review actions open sessionless Standard, Forced, or Cram queues; sessions are created only by explicit launchers, and Cram schedules only the first grade of a card per study day."
status: "Accepted"
date: "2026-11-26"
---

# 0204 — Ad-hoc Standard, Forced, and Cram review

- **Status:** Accepted
- **Date:** 2026-11-26
- **Related:** ADR 0045 (review stream and sets), ADR 0016 (ahead and filtered
  review), ADR 0018 (daily-limit accounting), ADR 0057 (query-scoped
  summaries), ADR 0138 (workstream ownership).

## Context

The Browser's **Review Set Now** and row menu, Quick Search's Review, and a
query/tag Study Now all started a persisted filtered set. That made a session a
side effect of selecting cards, and a ten-card cram pass could create a session,
pause the running set, and write a normal review log for every repeat.

The owner wants the Session pane, Session History, and Start Session launcher
unchanged, but sessions created only by an explicit action. Ad-hoc review still
needs three useful modes:

- **Standard** — today's due stream.
- **Forced** — review what is due now plus all new and all learning not
  reviewed today, ignoring the daily limits.
- **Cram** — practice any card in scope, including cards already reviewed
  today, with only the first grade of a card per study day changing the
  schedule.

## Decision

### Sessions are explicit

Only the Start Session launcher, the Weighted launcher, and Study Mode/optimizer
start a session. The Browser selection, Browser row menu, Quick Search Review,
and query/tag Study Now emit an ad-hoc request instead. The shell focuses Review;
the running session is left active and is returned to when the ad-hoc queue ends
or is exited. The Session pane and Session History are not changed.

### One read-only queue endpoint, three modes

`POST /v1/review/queue` accepts the same scope object as Start Session plus
`mode: "standard" | "forced" | "cram"` and returns the existing
`ReviewStreamOut`. It writes nothing. POST keeps a 2,000-row match selection and
an RSD scope out of the URL. The existing GET remains the ordinary stream.

- **Standard** reuses `_due_candidates`: due learning/relearning, review cards
  due for the study day, and new cards within the daily and per-deck limits.
- **Forced** adds every learning/relearning card not reviewed today (even with a
  future step), every due/overdue review card, and every new card in scope. It
  does not add review cards that are not due, and it bypasses the review and new
  limits.
- **Cram** includes every active card in scope — new, learning, and review —
  regardless of due date or whether it was reviewed today. No limits apply.

### Cram's first-grade rule

The first Cram grade of a card in a stored `study_day` is authoritative: it
writes the normal full `review_logs` row and updates the card through
`ReviewService`, bypassing daily claims. The check counts every log for that
card and day, including logs from Standard, Forced, learning steps, and earlier
Cram passes.

Every later Cram grade that day is practice-only:

- no `review_logs` row, no card update, no daily claim, no statistics, optimizer,
  or planner input;
- the API returns the FSRS preview for the chosen rating so the UI can show
  “schedule unchanged”;
- no undo entry exists for a practice grade.

The first-grade check and the authoritative insert share one write transaction
(SQLite `BEGIN IMMEDIATE`; PostgreSQL's card-row update serializes competitors).
Undoing the authoritative log removes it, so the next Cram grade that day can
become authoritative again.

### Contract

- `POST /v1/review/queue` — read-only scoped ad-hoc queue.
- `POST /v1/reviews/cram` — `{card_id, rating, duration_ms?, presentation_id?,
  review_log_id?}` returning `{scheduled, review|null, card, preview|null}`.
- `POST /v1/reviews` gains `bypass_limits` for Forced; it is rejected with a
  non-null `session_id`.
- No schema or migration change.

## Consequences

- Browsing, Quick Search, and query/tag Study Now no longer create sessions, pause
  the running set, or appear in Session History.
- Standard and Forced grades are ordinary sessionless reviews and count as
  `normal` in statistics. Authoritative Cram grades do too; practice grades are
  invisible to statistics, the FSRS optimizer, and the exam planner.
- An ad-hoc review of a card planned in the running set can resolve that item as
  skipped when the session is next read or resumed. The session itself is never
  paused or abandoned by an ad-hoc action.
- Practice Cram presentation records stay unlinked; they are not scheduling data.
- The queue uses the existing 10,000-candidate cap.
- The Cram local queue is memory-resident; “Cram again” reuses the loaded scope.
