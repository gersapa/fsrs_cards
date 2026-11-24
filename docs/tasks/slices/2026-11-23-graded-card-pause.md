---
title: "Graded-card pause"
summary: "Turn the optional Next card gate into a pause on the graded card: its back and statistics stay on screen until Next card, the hidden-front screen is retired, and Undo grade becomes menu-only."
status: "Delivered"
date: "2026-11-23"
adrs: "0189"
---

# Graded-card pause

## Objective

Fix the Review panel's optional Next card behavior. With the preference on, a
rating closed the answer side and showed a blank "front hidden" gate screen for
the following card. The owner's intent was the opposite: after a rating the card
that was just graded should stay on screen with its statistics, so it can be
read, undone, or edited before moving on, with no transition screen. Undo should
not be surfaced as a button or icon; it belongs in the card actions menu.

## Changes

- `ReviewPanel` holds the queue response the submit already returned in a
  pending-advance state while the pause is active, and applies it when **Next
  card** is pressed. The graded item therefore stays current: question, answer,
  presentation, flag, note, preview, and history all describe the card on screen.
- The hidden-front gate (`gateActive`, `openedCardKey`, `escapeGate`), the gate
  body, the one-off Escape gate, and the `review-next-gate` hook are removed.
  `reviewNavigation.ts` now has `summary` and `card` views; Escape on the front
  returns to the summary, and the answer side keeps the key.
- The card footer shows **Next card** in place of the four ratings while paused;
  the rating keys, answer auto advance, and question auto advance are suppressed.
  Space/Enter advance from the pause, and focus moves to the Next card button.
- The per-card timer freezes at the submitted duration; the next card's clock
  starts at Next card.
- After a rating, the panel refreshes the graded card's preview and history
  directly (the gate's separate paused-stats snapshot is gone); the Stats pane
  therefore follows the card on screen. The "Statistics for the card you just
  graded." note is kept for the pause. The card meta and the card-actions menu
  use the state the held queue update reports for the graded card, so the pause
  shows Learning or Review rather than the served New state.
- The header **Undo grade** button is removed; the card menu's Undo grade is the
  only path. Actions that remove the card or its note end the pause and advance;
  closing the floating Deck Options window during a pause advances.
- Session and scope events outside the pane clear the pause and reload;
  `cards.changed` and `library.changed` keep the pause so a flag or priority
  change does not pull the card away.
- The Settings section and comments describe the pause instead of a hidden front.
- No backend, schema, API, or scheduler change.

## Not in this slice

- No keyboard shortcut was added for Next card beyond Space/Enter.
- The Stats pane is not forced open during the pause; its remembered open state
  still controls it.
- No new action was added to the pause; edit and undo stay in the card menu.
- The ended/empty view after the last card's Next card intentionally carries no
  undo control (the menu exists only on a card).

## Verification

- `pnpm workbench:typecheck`, `pnpm workbench:test` (138 files, 1203 tests), and
  `pnpm workbench:build` pass.
- `tests/reviewNavigation.test.ts` covers the two-level Escape.
- `e2e/review-next-card.spec.ts` (rewritten) and `e2e/review-summary.spec.ts`
  pass 12/12 on isolated ports: default-off advance, a live Settings change that
  does not hide the card, the graded back staying until Next card, no
  `review-next-gate`, menu-only undo reachable during the pause, the Stats pane
  following the pause, the last card pausing, Space/Enter reveal/rate/advance,
  the pause wait excluded from `duration_ms`, presentations served after the
  summary, Deck Options closing back to the card, and the two-level Escape.
- The docs generator and the documentation test were run after the ADR and help
  updates.
