---
title: "0230 — Review history peek is in-memory and read-only"
summary: "During review, arrows step through cards already graded in this run in a read-only snapshot with its own front/back control; no review log, scheduler, or timing input changes."
status: "Accepted"
date: "2026-12-02"
---

# 0230 — Review history peek is in-memory and read-only

- **Status:** Accepted
- **Date:** 2026-12-02
- **Related:** ADR 0045 (review stream, sets, and sessions), ADR 0164 (one-step undo),
  ADR 0189 (graded-card pause), ADR 0200 (Focus and Theater), ADR 0221 (hover preview)

## Context

A review card is sometimes similar to one the learner has already answered. Comparing
the two would help study, but opening an earlier card must not change the FSRS
evaluation. Ordinary review is usually sessionless (`session_id: null`), and the panel
removes a graded card from its local queue after the delta, so neither the server nor the
local queue retains the rendered card. There is no endpoint that returns a card's content
by card ID, and re-fetching a session item would be unavailable for a stream.

The existing **Previous card info** action opens a one-step card-info dialog; it cannot
step back through several cards or show the card surface. One-step undo restores a grade,
but it is a write, not a comparison.

## Decision

1. **The trail is a client-side snapshot.** The Review panel keeps an in-memory,
   chronological list of cards graded in the current run (session, stream, or cram),
   captured when the graded card is left — **Next card**, Escape from the pause, or an
   immediate advance. It is capped at 50 entries and is never sent to the server.
   Skipped, cancelled, or unrated cards are never added.
2. **A past card is read-only.** No rating, show-answer, bury, edit, reset, suspend,
   note action, or submit is reachable from the past-card surface. Every write path also
   guards on the peek state as defense in depth. A past card therefore cannot add a
   review log, move `due`, or alter stability, difficulty, retention, or session counts.
3. **The past card has its own side.** It opens on **Back** (the card was already graded)
   and offers a read-only **Front / Back** segmented control; Space or Enter flips it while
   no button, input, dialog, or menu owns the key. Arrow keys remain history navigation.
4. **Navigation is one-dimensional.** `null` is the live current card. ArrowLeft opens the
   newest graded card and steps older, clamping at the oldest; ArrowRight steps newer and
   returns to the live card from the newest graded entry. There is no forward history
   beyond the live card. The same actions exist as header `‹`/`›` buttons.
5. **Peek time is excluded from the clock.** Entering peek freezes the live card's clock
   (or keeps an already frozen clock, such as stop-timer-on-answer or the graded pause);
   returning shifts `shownAt` by the peek interval, so `duration_ms` never includes it.
   Question and answer auto-advance timers are suspended while peeking and restart from
   their full duration on return.
6. **Escape peeks first.** While a past card is showing, Escape returns to the live card
   before answer → question → summary and before leaving Focus or Theater.
7. **Keyboard precedence is unchanged.** ArrowLeft/ArrowRight work on both faces, the
   graded pause, and while peeking, except in typing/media surfaces, dialogs, menus, IME
   composition, with modifiers, or when repeated. On the live answer side, an arrow
   configured as a rating key keeps its rating meaning, matching E/F/T.
8. **The trail follows the run.** It resets on scope/ad-hoc/cram/session transitions and
   is pruned by undo; a sessionless per-grade reload does not clear it. The Stats pane, its
   header button, card tools, and session controls are hidden or disabled while peeking,
   and the assistant's "current card" subject is cleared, so no surface describes the past
   card as the live one.
9. **No backend change.** There is no new endpoint, schema, migration, OpenAPI, or
   `api-client` change. Review logs remain append-only.

## Consequences

- Comparing earlier cards has no effect on recall or memorization valuation; only the
  current card's clock is paused, which prevents an inflated `duration_ms`.
- History is per panel instance and per run. Reloading the workbench or opening another
  Review pane starts an empty trail. This is deliberate: persisted history would need
  freshness, privacy, and cross-session retention rules.
- The past-card surface mirrors the live card's four rendering branches rather than
  sharing the panel's JSX. Unit and E2E coverage must include multiple choice, typed,
  inline-typed, and image-occlusion cards.
- The live card unmounts while a past card shows, so media playback stops for the
  comparison; returning restores the surface and its question/answer state untouched.
- Auto-advance restarts its countdown after a peek instead of resuming the remainder;
  this is recorded behavior, not a timing input.
- A side-by-side compare is out of scope. Peek replaces the card in the existing surface;
  a split view would need its own layout decision.
