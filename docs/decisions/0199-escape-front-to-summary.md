---
title: "0199 — Escape on the question side returns to the Review summary"
summary: "Escape on the card question side returns to the pre-flight summary; Escape on the answer side still cancels back to the question side, and the summary/graded pause ignore it."
status: "Superseded"
date: "2026-11-24"
---

# 0199 — Escape on the question side returns to the Review summary

- **Status:** Superseded by ADR 0241 (the question-side clause).
- **Date:** 2026-11-24
- **Related:** ADR 0194 (Escape cancels an unrated repetition), ADR 0146 (review
  summary and layered Escape).

## Context

ADR 0194 made Escape cancel an unrated repetition from either card side and
restart the question side. The owner wants a navigation hierarchy instead:

- Escape on the grading/answer side returns to the question side.
- Escape on the question side returns to the pre-flight summary.

The summary is the page a reader uses to leave or re-enter a review, so a
question-side Escape should go back to it rather than silently restart the
same front.

## Decision

- **Question side + Escape returns to the pre-flight summary.** The attempt is
  abandoned: no review log, scheduling change, or allowance claim; the typed
  answer, choices, reminder, presentation, and clock reset. The summary's
  **Next card** starts a fresh front for the same card.
- **Answer side + Escape cancels back to the question side.** The ADR 0194
  answer-side behavior is retained, including a fresh shuffled presentation for
  an answered Multiple Choice card.
- **The summary and the graded pause ignore Escape.** Overlays (menus, dialogs,
  the Deck Options window) still consume it first.
- **Card controls do not block the gesture.** Escape works while the typed-answer
  input or a Multiple Choice radio is focused. Contenteditable surfaces,
  dialogs, and menus keep their own Escape handling.
- **No backend, schema, API, or scheduler change.**

## Consequences

- This amends the question-side clause of ADR 0194; the answer-side clause
  remains.
- The card surface is reset before the summary appears, so returning via Next
  card does not preserve a typed answer or selection.
- `reviewNavigation.ts` models the decision as `summary | cancel | none`.
- `tests/reviewNavigation.test.ts` and `e2e/review-summary.spec.ts` cover the
  new hierarchy, the no-log guarantee, the summary's Escape no-op, the graded
  pause, and overlay ordering.
