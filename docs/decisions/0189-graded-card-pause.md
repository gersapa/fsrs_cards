---
title: "0189 — Graded-card pause instead of a hidden-front gate"
summary: "The optional Next card pause keeps the graded card on screen with its statistics until Next card; the hidden-front gate and the header Undo grade control are retired."
status: "Accepted"
date: "2026-11-23"
---

# 0189 — Graded-card pause instead of a hidden-front gate

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0104 (tabbed Review card actions and the floating Deck Options
  window), ADR 0146 (Review summary and layered Escape), ADR 0164 (undo the last
  grade).

## Context

The optional **Next card** preference was implemented as a gate that hides the
following card's front. After a rating the answer side closed and the gate screen
appeared — a hint that the front was hidden — while the queue advanced behind it.
The just-graded card's content was gone; its statistics survived only in the
Stats pane, which is closed by default. Undo stayed reachable in the header and
the card menu, and the next card needed a second press of Next card.

The owner's intent for the preference was the opposite of that screen: the
pause should be the moment to review the card that was just graded — its
question, answer, and refreshed statistics — and to undo or edit it before
moving on. A transition screen that hides the card defeats that purpose.

## Decision

- **Pause on the graded card.** When Settings → Study → **Next card** is on, a
  rating leaves the graded card on screen in its revealed state (question and
  answer), with its refreshed retrievability and history and the state the
  rating produced. **Next card** (or Space/Enter) applies the queue update the
  server already wrote and shows the following card's front directly.
- **No hidden-front gate.** The "front is hidden until you press Next card"
  screen is removed, as is the one-off gate Escape used to arm. A card's front is
  on screen whenever that card is current. There is no blank screen between
  cards.
- **Setting semantics.** The preference is a post-rating pause. Turning it on
  affects the next rating and never hides the card already on screen; turning it
  off affects later ratings only. It stays profile-local under
  `fsrs-cards.review.next-card.v1`, defaults off, applies to the stream and to
  sessions, and is set only in Settings.
- **Statistics follow the card.** The Stats/Preview pane describes the card on
  screen, including during the pause (refreshed after the rating, with the note
  "Statistics for the card you just graded."). It switches to the next card only
  when Next card is pressed. The pane's open state is unchanged: it is remembered
  per browser profile and defaults closed.
- **Timer.** The per-card clock freezes at the rating's duration during the
  pause, and the next card's clock starts at Next card, so neither the pause nor
  the ready wait enters `duration_ms`.
- **Suppressed input.** While paused, the rating keys and the answer auto advance
  are inactive; a focused Next card button owns Space/Enter. The flag button and
  the card actions menu stay available.
- **Undo is menu-only.** The header **Undo grade** button is removed. Undo lives
  in the card actions menu's Card tab, which stays reachable during the pause.
  After the last card's Next card, the ended/empty view carries no undo control.
- **Queue actions.** A card action that removes the card, and a note action that
  removes its note, end the pause and advance. Closing the floating Deck Options
  window during a pause advances instead of restarting an already-rated
  repetition.
- **Escape.** Escape walks `card front → summary`; Escape on the answer side
  (including the pause) does nothing. This replaces the layered gate walk of
  ADR 0146.
- **No backend, schema, or contract change.** The server already advanced the
  queue on submit; the panel holds that response until Next card.

## Consequences

- The number of presses per card does not change (rate, then Next card), but the
  screen between them is the card just graded, not an empty gate.
- The displayed session counts come from the held queue state, so a grade is
  reflected immediately while the card stays on screen.
- Card actions taken during the pause act on the graded card — the card in view —
  rather than on the hidden next card.
- Undo during the pause removes the grade, ends the pause, and returns to the
  restored card's question side.
- The last card of a set pauses too; its Next card falls back to the stream or
  the ended state.
- `reviewNavigation.ts` has two views instead of three, and the `review-next-gate`
  test hook is gone.

This amends the hidden-front gate behavior recorded for the 2026-11-12 Next card
refinement and the layered Escape clause of ADR 0146, and the header-undo clause
of ADR 0164. The rest of those decisions remain in force.
