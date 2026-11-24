---
title: "Escape cancels an unrated repetition"
summary: "Escape on the card cancels the current repetition from the question or answer side, resets the question side without writing a review, and does nothing after a rating or on the summary."
status: "Delivered"
date: "2026-11-24"
adrs: "0194"
---

# Escape cancels an unrated repetition

## Objective

Make Escape cancel the current repetition at any point before a rating. The
answer/grading side previously ignored Escape by design (ADR 0146), so a learner
who reached the rating buttons could not abandon the attempt, which read as a
broken shortcut.

## Changes

- `shouldCancelRepetition` replaces the layered `nextEscapeTarget` in
  `reviewNavigation.ts`: Escape cancels from the card unless an overlay owns the
  key or a grade is waiting on Next card.
- The Review panel's Escape handler calls a new `cancelRepetition`, which runs the
  shared `resetCardSurface`: question side, cleared typed answer and
  multiple-choice selection, cleared reminder, fresh clock, and a re-served
  recognition presentation. No request is made and no event is emitted, so no
  review log, scheduling change, or allowance claim results.
- Escape no longer opens the summary; the summary still appears on mount and pane
  activation and ignores Escape. Escape during the graded pause does nothing.
- The handler treats a document-body keydown target as belonging to the card,
  because clicking Show answer unmounts the focused button.
- `reviewNavigation.test.ts` covers the cancel decision; `review-summary.spec.ts`
  covers cancellation from both sides, the re-served multiple-choice
  presentation, Escape on the summary, and overlay priority; `review-next-card.spec.ts`
  covers Escape doing nothing after a rating.
- No backend, schema, API, or scheduler change.

## Not in this slice

- Escape inside the typed-answer input still belongs to the field; the input is
  excluded like other text targets.
- No keyboard shortcut was added to open the summary; it opens on mount and on
  pane activation.
- Escape does not undo a written grade.

## Verification

- `pnpm workbench:typecheck` passes; Vitest 139 files / 1227 tests pass.
- `e2e/review-summary.spec.ts`, `e2e/review-next-card.spec.ts`,
  `e2e/review-shortcuts.spec.ts`, and `e2e/review-stream.spec.ts` pass 24/24 on
  isolated ports.
- Documentation regenerated; the documentation test passes.
