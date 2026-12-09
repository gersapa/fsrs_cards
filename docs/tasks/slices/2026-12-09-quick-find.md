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
  helpers, read-only card renderer, and the floating window.
- `shell/reviewLiveCard.ts` publishes each Review pane's card.
- `ReviewPanel` subscribes to the trail store, freezes/restores the clock, publishes its
  live card, gates rating/reveal/auto-advance/history/card tools while open, and drops a
  scheduled card from a sessionless queue.
- `Workbench` opens/closes the overlay, tracks the last Review pane, installs the shortcut
  in the main window and each popout, and closes the overlay when the target is removed or
  the layout resets.
- `ReviewPanel` undo removal now prefers the log id (`removeHistoryEntry`) and falls back
  to the newest card entry.
- New `tests/quickFind.test.ts` and extended `tests/reviewTrail.test.ts`; new
  `e2e/quick-find.spec.ts`. No API, schema, migration, OpenAPI, or generated-client change.

## Verification

- `pnpm workbench:typecheck`, `pnpm workbench:test` (181 files, 1576 tests), and
  `pnpm workbench:build`.
- `e2e/quick-find.spec.ts` (7 passed, `--workers=1`) covers preview/return and the timer
  freeze, a real grade plus trail, active-set Cram, daily-limit fallback, recognition
  multiple choice, Browse exclusion, and modal exclusion; `review-shortcuts.spec.ts` gains
  the Ctrl+F open/Escape-return case.

## Deferred

Undo inside the overlay, typed-answer entry, an editor-specific find shortcut, note-level
preview, hover expansion, saved searches, and immediate sibling reconciliation.
