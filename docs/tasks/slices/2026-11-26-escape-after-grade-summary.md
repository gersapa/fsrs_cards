---
title: "Escape after a grade returns to the Review summary"
summary: "Escape during the graded pause applies the held queue and opens the summary, including after the last card, and the summary's Next card advances."
status: "Delivered"
date: "2026-11-26"
adrs: "0207"
---

# Escape after a grade returns to the Review summary

## Objective

With the optional **Next card** pause on, a rating holds the queue and leaves the
graded card on screen; Escape did nothing. Make Escape leave that pause for the
summary, including after the last card, without cancelling the written grade.

## Changes

- `reviewNavigation.ts` returns `"summary"` from `escapeActionFor` while the graded
  pause is active. The summary view and overlays still return `"none"`.
- `ReviewPanel`'s Escape handler resumes the pause (applying the held queue exactly
  as **Next card** does) and then opens the summary. The grade is untouched.
- `startFromSummary` resumes a held pause, so a summary shown over the pause (for
  example after the pane becomes active again) advances instead of returning to the
  paused card; summary Space/Enter follows it.
- Focus/Theater back out one step per Escape: graded card → summary → leave the
  mode.
- Unit tests cover the paused action in both the normal and presentation models;
  `e2e/review-next-card.spec.ts` covers the pause, the last card, and the summary's
  Next card.
- No backend, schema, API, or scheduler change.

## Not in this slice

- The summary content, counts, and workload estimate are unchanged.
- The pause's timer, statistics, undo, and queue-hold semantics are unchanged.
- Escape on the question side, the answer side, and the summary is unchanged.

## Verification

- `pnpm workbench:typecheck` passes.
- `pnpm workbench:test` passes, including the updated `reviewNavigation` and
  `reviewPresentation` unit suites.
- `pnpm workbench:build` passes.
- `e2e/review-next-card.spec.ts`, `review-summary.spec.ts`,
  `review-presentation.spec.ts`, and `review-action-bar.spec.ts` pass.
- `pnpm docs:generate` and the documentation test pass.
