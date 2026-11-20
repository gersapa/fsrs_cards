---
title: "0164 — One-step undo of the latest review"
summary: "Let the reviewer undo its most recent grade: restore the card exactly, remove the review log, return the session item to planned, reset the presentation, and reverse an automatic leech side effect."
status: "Accepted"
date: "2026-11-20"
---

# 0164 — One-step undo of the latest review

- **Status:** Accepted
- **Date:** 2026-11-20
- **Amends:** 0018 (daily-limit accounting), 0027 (leeches), 0028 (review card actions)
- **Related:** 0045 (sets and reconciliation), 0059 (assistant boundaries), 0152 (content
  recycle bin), 0005 (fsrs-core boundary).

## Context

A learner can misclick a rating during repetitions and currently has no way back: the card,
its review log, the session item, and the day's allowance have already been committed. Anki
offers a one-step undo, and the reviewer's card-actions menu is the natural place to expose
it.

The review log is append-only (`domain-model.md`, invariant 3), but it is also the source
for statistics, the optimizer, history replay, the daily allowance, and exports. Those readers
live inside `fsrs_core` and cannot be taught to ignore a "voided" marker. Keeping the log and
restoring only the card would therefore double-count the review everywhere. The log row must
be removed.

The review log stores the pre-review state, step, stability, difficulty, reps (`sequence`),
and the lapse transition, but not the pre-review `due` or `last_review`. Restoring a card
without those two values would give it the wrong due date.

`fsrs_core` has no undo operation, and the app must not reimplement scheduling math. Restoring
the stored pre-review row is not scheduling math: it is a replay of a value that already
existed.

## Decision

- **Scope.** The app undoes exactly the card's latest review, once. There is no undo stack and
  no undoing a review that a newer review has superseded.
- **Eligibility.** Undo is available for a stream review and for a review whose session is
  active or paused, provided no newer session exists. A session that completed as part of
  this review is reopened only when no other session is active and no newer session exists.
  A manually ended, abandoned, or deleted session is not undoable. Starting any newer
  session — active, paused, or completed — makes the older session's reviews ineligible.
- **Atomic reversal.** One transaction restores the card row, returns the session item to
  `planned` and clears its log link, resets every presentation linked to the review to
  unanswered, and deletes the review log. The card restore uses the log's `*_before` fields
  and `sequence`, plus a snapshot for `due` and `last_review`.
- **Snapshot.** A `review_undo_snapshots` row holds only `due_before`, `last_review_before`,
  and the automatic leech action, keyed by log and card. It is written in the same transaction
  as the review, replaced by the card's next review, and removed with the log. It is internal
  state, never exported or shown.
- **Presentation.** Clearing `answered_at`, the selected option, and the snapshot's selected
  flags makes the card answerable again. A later serving creates a fresh presentation.
- **Leeches.** The snapshot records whether the review automatically suspended the card, added
  the `leech` tag, or found the tag already present. Undo reverses only the action it recorded,
  and only while the suspension is still the leech suspension, so later manual changes survive.
- **No undo record.** The removed review no longer appears in history, statistics, the
  optimizer, exports, the daily allowance, or the session counts. No audit row or undo history
  is retained.
- **UI.** The reviewer's card-actions menu carries **Undo grade** with the latest rating as a
  hint. It is available while its panel holds a grade, including while the next card is shown,
  and the Review header repeats it when the final grade leaves no card on screen. Starting a
  different session retires it.

## Consequences

- Invariant 3 gains a second explicit exception: a user-triggered undo removes one review log.
  It is bounded to the card's latest review and to an open review context, and unlike the
  Recycle Bin purge it is not an administrative deletion of content.
- The review log is physically deleted, so a future synchronization layer must treat this as
  a deletion (a tombstone), not as an append-only update. The snapshot row is not a substitute:
  it is deleted with the log.
- Statistics, retention counts, optimizer inputs, and `.fsz` exports lose the review, which is
  the intent of "the review never happened".
- The daily allowance returns automatically because claims are counted from stored logs.
- A card that changed after the review (a manual reschedule, another review, or a reset) makes
  undo refuse with a conflict instead of overwriting the newer state.
- Auto-completed sessions reopen when possible; an undo never displaces a session that is
  already active.
