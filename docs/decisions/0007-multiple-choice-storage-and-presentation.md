---
title: "0007 â€” Multiple-choice storage and presentation"
summary: "Multiple-choice cards must show options in a different position on every repetition. No option may remain in the same position as in the immediately previous…"
status: "Accepted"
date: "2026-10-31"
---

# 0007 â€” Multiple-choice storage and presentation

- **Status:** Accepted
- **Date:** 2026-10-31
- **Amended:** 2026-11-03 — field storage/authoring and the single-selection model are superseded by ADR 0046; the two-phase review, no-fixed-point shuffle, and manual rating remain.

## Context

Multiple-choice cards must show options in a different position on every repetition. No
option may remain in the same position as in the immediately previous presentation. The
feature is not in Anki; SuperMemo used incremental multiple choice. v1 also needs a clean
path to future review modes such as one-by-one.

## Decision

- The `multiple_choice` note type stores `prompt` in note fields and options in a
  normalized `note_options` table: `option_id`, `user_id`, `note_id`, `position`, `text`,
  `is_correct`, `deleted_at`.
- Normal authoring allows 2â€“5 options; the absolute hard cap is 8. A check constraint on
  presentation positions allows `0..7`.
- Authoring `position` is immutable ordering metadata and is never changed by reviews.
- `card_presentations` records each serving: presentation ID, user, card, optional
  pre-generated `review_log_id`, timestamps, selected option, correctness.
- `card_presentation_options` records the displayed order:
  `(presentation_id, option_id, display_position)` with uniqueness on both the option and
  the position.
- On serving, the server loads the previous completed presentation and generates a
  permutation with no fixed point for every option present in both presentations.
  Rejection sampling is bounded; the fallback is a guaranteed cyclic rotation of the
  carried options. Two options always swap.
- Serving persists the presentation before returning the card. Authoring order is
  unchanged after any number of presentations.
- Review is two-phase:
  1. serve question and shuffled options without correctness;
  2. submit the selection (persisted, correctness revealed, no FSRS write);
  3. the learner self-rates AGAIN/HARD/GOOD/EASY;
  4. the rating calls `ReviewService` exactly once using the pre-generated log ID, and
     links the presentation to the log in the same transaction.
- Correctness never auto-selects a rating.
- Editing options invalidates unsubmitted presentations; completed presentations keep
  stable option IDs for audit. Removed options are never shown again.

## Consequences

- Presentation rows are review metadata, not scheduling state; they never affect FSRS.
- The shuffle rule is testable: two options always reverse; 3â€“5 options never keep a
  carried option in place; added/removed options only constrain shared IDs.
- Storage grows one presentation row per served multiple-choice card; a retention policy
  is a later decision.
