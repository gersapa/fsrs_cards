---
title: "Escape on the question side returns to the Review summary"
summary: "Review Escape now follows the summary/card hierarchy: the question side returns to the pre-flight summary, the answer side cancels to the question side, and the summary/graded pause ignore it."
status: "Delivered"
date: "2026-11-24"
---

# Escape on the question side returns to the Review summary

## Objective

Make Escape navigate the Review hierarchy instead of always restarting the
card: on the question side it should return to the pre-flight summary; on the
grading/answer side it should keep returning to the question side.

## Changes

- `reviewNavigation.ts` replaces `shouldCancelRepetition` with
  `escapeActionFor(view, {overlayOpen, paused, revealed})`, returning
  `"summary"`, `"cancel"`, or `"none"`.
- `ReviewPanel` tracks the current face with `revealedRef`. Escape on the
  question side resets the attempt and opens the summary; Escape on the answer
  side resets to the question side. The summary, the graded pause, and overlays
  keep the key.
- Escape now works while the typed-answer input or a Multiple Choice radio is
  focused; contenteditable surfaces, dialogs, and menus still own Escape.
- The summary's existing clock freeze and `startFromSummary` restart make its
  **Next card** open a fresh front for the same card.
- No backend, schema, API, or scheduler change.

## Not in this slice

- The answer-side cancel behavior is unchanged (ADR 0194).
- The summary and the graded pause still ignore Escape.
- No change to the Review summary content or the session model.

## Verification

- `pnpm workbench:typecheck` passes.
- The workbench unit suite passes (144 files, 1,255 tests), including the
  updated `tests/reviewNavigation.test.ts`.
- `pnpm workbench:build` passes.
- `e2e/review-summary.spec.ts` is updated for the new hierarchy (front →
  summary, Next card → fresh front, answer side → front, no log, summary/pause
  no-op, overlays first). The focused E2E run is currently blocked by an
  unrelated in-progress backend change in the shared worktree
  (`Deck.priority_weight` missing); re-run
  `e2e/review-summary.spec.ts`, `review-next-card`, `review-shortcuts`,
  `review-stream`, and `review-deck-options-window` once the backend is
  consistent.
- Documentation regenerated; the documentation test passes.
