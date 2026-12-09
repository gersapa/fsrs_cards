---
title: "Auto Advance reminder polish"
summary: "Show Reminder displays a reminder and waits; it never reveals the answer or rates the card, and a multiple-choice card never reveals itself on a timer."
status: "Delivered"
date: "2026-12-08"
adrs: "—"
schema: "68"
---

# Auto Advance reminder polish

## Objective

DO-9 of the [deck options slice map](../deck-options-slice-map.md): settle the
**Show Reminder** contract and make the page honest about it. The timer already showed a
reminder instead of acting, and multiple-choice questions never revealed themselves, but
the Options note described that working behavior as a limitation.

## Decisions

- **Reminder pauses by design.** Show Reminder displays a reminder and waits for the
  user. It never reveals the answer and never rates the card, matching ADR 0027 and
  Anki's reminder. The alternative — making the reminder act — was rejected.
- **Recognition cards never reveal on a timer.** A multiple-choice card that requires an
  answer submission stays on the question side regardless of the question action; Show
  Reminder asks for an answer instead. Free-recall multiple-choice cards follow ordinary
  card behavior.
- **Pure decision helpers.** The action-to-outcome mapping lives in
  `panels/review/autoAdvance.ts` so the node Vitest setup can lock it without a DOM
  harness; the panel keeps the timers and state transitions.
- **No behavior, schema, or API change.** This is a documentation and test slice.

## Changes

- `apps/workbench/src/panels/review/autoAdvance.ts` gains `questionAutoAdvance` and
  `answerAutoAdvance` with the reminder messages.
- `ReviewPanel.tsx` calls those helpers from both auto-advance timers; the timers,
  guards, and dependencies are unchanged.
- The Deck Options **Timers and Auto Advance** note now states the contract, and
  `docs/help/decks.md`, `docs/architecture/workbench-shell.md`, and `docs/testing.md`
  describe it.
- `apps/workbench/tests/autoAdvance.test.ts` covers the reveal/reminder/wait matrix and
  every answer action.

## Verification

- `tests/autoAdvance.test.ts` passes (7 cases).
- Workbench typecheck, the full workbench unit suite, and the production build pass;
  the documentation and help-coverage tests pass.
- E2E was not run; the timers themselves are unchanged and the existing Review e2e
  specs do not assert auto advance.
