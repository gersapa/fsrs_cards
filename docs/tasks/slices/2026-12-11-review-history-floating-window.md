---
title: "Review history as a movable floating window"
summary: "Makes the shared Review history dialog a non-modal draggable window anchored 20px above the Review pane, with source-aware placement and Escape closing it before Review's card hierarchy."
status: "Delivered"
date: "2026-12-11"
adrs: "0255"
schema: ""
---

# Review history as a movable floating window

## Objective

Let a reviewer move the repetition history aside instead of having a centered modal cover
the card, while keeping the window near the Review pane: its lower border sits about 20px
above the Review pane's lower border. Escape must close the history window first whenever
it overlaps Review, even with focus on the card behind. Openers outside Review fall back to
the app window's bottom edge.

## Decisions

- `ReviewHistoryDialog` renders through the existing non-modal `FloatingWindow`, reusing its
  drag, resize, and document-level Escape stack.
- `reviewHistory.openRequested` carries a `source` (`review`, `browse`, `quick-search`,
  `note-editor`). Only `review` anchors to the visible `[data-testid="review-panel"]`; the
  others anchor to the viewport bottom.
- The initial box is computed by a new pure `anchoredFloatingBox` helper: bottom gap 20px,
  horizontally centred on the anchor, clamped by the shared floating-window limits.
- Position is not remembered: each open re-anchors at the 20px gap, while the user can drag
  the window during that open.
- The modal scrim, focus trap, and title row are removed; the floating title bar owns the
  title, Help button, and close control.
- A Review-opened window follows its pane's displayed card through `review.cardShown`
  (including a peeked past card) and refreshes on `review.submitted`/`review.undone` for the
  card it shows. Other openers stay pinned to the card they opened on.

## Implementation

- `apps/workbench/src/shell/floatingWindowGeometry.ts`: `FloatingAnchorRect` and
  `anchoredFloatingBox`.
- `apps/workbench/src/shell/FloatingWindow.tsx`: optional `initialPlacement` prop used by
  the initial-box state initializer.
- `apps/workbench/src/shell/ReviewHistoryDialog.tsx`: `FloatingWindow` render, anchor lookup
  from the opener source, content wrapper; no focus trap. A `target` card state follows
  `review.cardShown` for the opening `panelId`, and a refresh token reuses the fetch effect
  on `review.submitted`/`review.undone`.
- `apps/workbench/src/shell/ReviewHistoryDialog.module.css`: removed modal backdrop/dialog
  chrome, added the flex content wrapper, and let the table fill the resizable window.
- `apps/workbench/src/shell/events.ts`: `ReviewHistorySource`, the optional `source` and
  `panelId` fields on `reviewHistory.openRequested`, and `review.cardShown`.
- `apps/workbench/src/shell/Workbench.tsx`: stores and passes the source and pane ID.
- `apps/workbench/src/panels/review/ReviewPanel.tsx`: emits the displayed card (live or
  peeked) with its pane ID.

## Verification

- `pnpm --filter @fsrs-cards/workbench typecheck` — passed.
- `pnpm --filter @fsrs-cards/workbench exec vitest run
  tests/floatingWindowGeometry.test.ts` — 21 passed.
- `pnpm --filter @fsrs-cards/workbench exec playwright test review-history.spec.ts` — 9
  passed, including the anchor/drag/Escape test and the new grade-refresh, Next-switch, and
  peek-follow test.
- `pnpm ci:frontend` — passed (client typecheck/test, workbench typecheck/test, and build).
- `uv run pytest tests/architecture/test_documentation.py -q` — 14 passed;
  `pnpm docs:check` reports the generated indexes current.

## Deferred

Remembering a dragged position per profile, keyboard-only window movement, and a
20px anchor relative to a detached Review window are out of scope. The Revision Scheduler
remains a placeholder.
