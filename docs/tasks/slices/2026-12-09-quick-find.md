---
title: "Quick Find during Review"
summary: "Ctrl/Cmd+F opens a shell-owned window that searches and previews cards, grades one as a real sessionless review or Cram, and appends it to the Review trail."
status: "Delivered"
date: "2026-12-09"
adrs: "0248"
schema: ""
---

# Quick Find during Review

## Objective

Open a floating Quick Find from any pane during a repetition, search cards, preview one
read-only, grade it without replacing the Review queue or losing the card on screen, and
return to exactly the same place. A graded result joins the Review pane's existing
past-card trail.

## Decisions

- The overlay is shell-owned and modal; the shell captures and restores the opener element
  and portals into the active pane's owning document, including popouts.
- Ctrl/Cmd+F is global except inside a modal dialog and the Browse pane, which keeps it for
  its search box. A second press focuses Quick Find's search. The shortcut is installed per
  window.
- Preview never serves a presentation and never writes. Recognition multiple-choice serves
  only when the user chooses **Grade this card**.
- The grade is a sessionless real review when no set is active and Standard serves the
  card; otherwise Cram. A `409 daily_limit_exceeded` retries once as Cram with the same
  `review_log_id`; no other error falls back. The live card, an unavailable card, and a
  missing Review target are blocked with specific messages.
- Only graded cards join the trail. The entry stores the pre-grade snapshot and the client
  log id, so Undo prefers the exact id and retries stay idempotent.
- Opened/closed events freeze and restore the card clock with the overlay interval
  removed; auto-advance restarts at full interval, and review shortcuts stay inactive.
- Shared review/search modules moved to `src/shell/` behind re-export shims so the shell
  never imports a panel.

## Implementation

- `shell/reviewCard.ts`, `shell/typedAnswer.ts`, `shell/reviewPeek.ts`,
  `shell/reviewTrailStore.ts`, and `shell/quickSearch/` hold the shared modules;
  `shell/quickSearch/runQuickSearch.ts` is the one search path.
- `shell/quickFind/` holds the shortcut resolver/installer, search hook, grade decision
  helpers, read-only card renderer, and the floating window. Preview reads
  `GET /v1/review/cards/{card_id}/content`, a read-only render of any existing card;
  suspended and buried cards stay previewable, their grade is blocked by state, and a
  deleted card is a 404.
- `shell/reviewLiveCard.ts` publishes each Review pane's card.
- `ReviewPanel` subscribes to the trail store, freezes/restores the clock, publishes its
  live card, gates rating/reveal/auto-advance/history/card tools while open, and drops a
  scheduled card from a sessionless queue.
- `Workbench` opens/closes the overlay, tracks the last Review pane, installs the shortcut
  in the main window and each popout, and closes the overlay when the target is removed or
  the layout resets. Popout registrations wait for the real page's `load`: Dockview calls
  `onDidOpen` while the window is still on `about:blank`, so document-scoped setup made
  there would be discarded by the navigation to the popout page.
- `ReviewPanel` undo removal now prefers the log id (`removeHistoryEntry`) and falls back
  to the newest card entry.
- New `tests/quickFind.test.ts` and extended `tests/reviewTrail.test.ts`; new
  `e2e/quick-find.spec.ts`. The read-only preview endpoint adds
  `apps/api/tests/integration/reviews/test_card_content.py`; the OpenAPI snapshot and
  generated client were regenerated. No schema or migration change.

## Verification

- `pnpm workbench:typecheck`, `pnpm workbench:test` (181 files, 1576 tests), and
  `pnpm workbench:build`.
- `apps/api/tests/integration/reviews/test_card_content.py` (2 passed) covers content for
  suspended and buried cards and a 404 for a deleted card.
- `e2e/quick-find.spec.ts` (10 passed, `--workers=1`) covers preview/return and the timer
  freeze, a real grade plus trail, active-set Cram, daily-limit fallback, recognition
  multiple choice, Browse exclusion, modal exclusion, suspended/buried preview with a
  blocked grade, Ctrl+F inside a note-editor field with focus returned, and Ctrl+F in a
  detached Review pane staying in that window;
  `review-history.spec.ts` gains a Quick Find grade walking the past-card trail with
  ArrowLeft/ArrowRight, and `review-shortcuts.spec.ts` gains the Ctrl+F open/Escape-return
  case.

## Deferred

Undo inside the overlay, typed-answer entry, an editor-specific find shortcut, note-level
preview, hover expansion, saved searches, and immediate sibling reconciliation.
