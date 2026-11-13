---
title: "0027 — Leeches, suspension, timers, and auto advance"
summary: "The deck options pane needs Anki's leech handling and review presentation settings without putting them on the FSRS scheduling path. The cards table is owned…"
status: "Accepted"
date: "2026-11-01"
---

# 0027 — Leeches, suspension, timers, and auto advance

- **Status:** Accepted
- **Date:** 2026-11-01

## Context

The deck options pane needs Anki's leech handling and review presentation settings without
putting them on the FSRS scheduling path. The `cards` table is owned by the fsrs-core
adapter, and suspension must remove a card from every queue without deleting it or its
review history.

## Decision

- **Preset options:** `preset_options` stores `leech_threshold` (default 8), `leech_action`
  (`tag` or `suspend`; default `tag`), maximum answer seconds (default 60), show timer,
  stop timer on answer, auto-advance question/answer seconds, and the two auto-advance
  actions. Options are versioned with compare-and-set.
- **Leech trigger:** after an `Again` on a review card, the action fires when the card's
  lapse count reaches the threshold and again every half-threshold. Threshold 0 disables
  leech handling.
- **Tag Only:** add a `leech` tag to the note, preserving existing tags.
- **Suspend:** insert `(user_id, card_id)` into `card_suspensions`. Suspended cards are
  excluded from normal, weighted, and ahead queues until manually unsuspended. The FSRS
  card row, due date, and review history are untouched.
- **Note suspension** (suspending every card of a note) is future work; the current flag is
  card-level.
- **Timers:** the Review panel records `duration_ms` from card display to rating, capped by
  maximum answer seconds when that value is positive. The on-screen timer is optional and
  freezes on answer when configured.
- **Auto advance:** with non-zero question/answer seconds, the panel reveals the answer or
  applies the configured rating. Show Reminder pauses and displays a reminder; it never
  rates the card.
- **Burying** is not part of this decision; it remains a later queue wave.
- A leech action failure after a committed review is logged and never rolls back or fails
  the review.

## Consequences

- Migration `0010_preset_options_and_suspensions` adds `preset_options` and
  `card_suspensions`.
- Review submission calls the content service after the core review commits; the action is
  best effort.
- Queue composition filters suspended card IDs; session item payloads expose `preset_id` so
  the Review panel can load the preset's presentation options.
- The desktop bundle must include `fsrs-rs-python` separately; this decision does not add a
  scheduling dependency.
