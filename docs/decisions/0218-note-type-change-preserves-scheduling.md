---
title: "0218 — Change Note Type keeps matched card scheduling"
summary: "A note-type conversion rebinds existing cards when the target has a matching template; only added card types start fresh."
status: "Accepted"
date: "2026-11-29"
---

# 0218 — Change Note Type keeps matched card scheduling

- **Status:** Accepted
- **Date:** 2026-11-29
- **Related:** ADR 0034 (change note type), ADR 0047 (positional conversion),
  ADR 0212 (active-only binding uniqueness), ADR 0217 (statistics history).

## Context

The conversion path soft-deleted every active card binding and created new
cards from the target templates. That was described as fresh FSRS state
(ADR 0034), but it also reset every due date, stability, difficulty, suspension,
flag, and per-card importance, and it made the Card Counts pie read almost
entirely New after a large conversion. The review log was append-only, yet the
cards themselves were gone.

Anki's Change Note Type keeps scheduling for cards it can map to the target
templates; only unmatched cards are removed. Users reasonably expect the same:
changing how a note is presented should not erase learning progress.

## Decision

- **Match before rebuilding.** The conversion pairs active bindings with the
  target's generated cards in this order: exact `(template_key, ordinal)`, then
  the same template name and ordinal, then the remaining cards in source/target
  order.
- **A matched binding is rebound in place.** The binding row keeps its id and
  `fsrs_card_id`; only `template_id`/`template_key`/`ordinal` move to the
  target template. The card row keeps its due date, state, stability,
  difficulty, reps, lapses, version, suspension, flags, burials, importance
  override, and review logs.
- **The target deck's preset applies, retention follows the command.** A
  matched card moves to the target preset. Per-card retention overrides are
  kept unless the update explicitly changes retention. Added cards receive the
  same preset and the shared/requested retention as before.
- **Unmatched active bindings are soft-deleted; unmatched target cards start
  fresh.** A Basic note converted to Basic + Reversed keeps its Forward card
  and starts the Reverse card new. A two-card note converted to a one-card
  type keeps the best match and drops the other binding, whose review history
  still counts for the live note (ADR 0217).
- **A soft-deleted binding is reactivated when it matches again.** The
  conversion and template-reconciliation paths consider deleted bindings for
  exact template-key matches (and template-name matches for conversions).
  Converting back to a type that had dropped a card, or filling a field that
  lets a conditional template generate its card again, restores the same card
  id, due date, and FSRS state instead of minting a fresh card. Arbitrary
  order-based pairing remains limited to active cards, so a genuinely new card
  type is not given stale scheduling. **Learner deletions are never
  reactivated**: bindings deleted with reason `user` or `undo` stay in the
  Recycle Bin until the learner restores them, and a matching conversion
  creates a new card instead.
- **No migration.** The change is in the conversion and template-reconciliation
  services; existing card rows, bindings, and review logs are untouched. This
  supersedes the "fresh FSRS state for every converted card" clause of ADR 0034
  and ADR 0047.

## Consequences

- A note-type change no longer resets learning progress for cards the target
  can present. Card Counts, due dates, and scheduling remain meaningful after
  a bulk conversion.
- A converted note can keep a binding whose `template_id` now belongs to the
  target type, so a source note type with no remaining notes or bindings can be
  deleted outright instead of being hidden only because its templates were
  referenced.
- Field and template content changes still never touch FSRS state by
  themselves. A template that stops generating a card soft-deletes its binding;
  when it generates the card again, the same binding and card state come back.
- Tests review a card, convert a one-card note across different template keys,
  and assert the same card id, due date, state, reps, stability, and difficulty
  survive; another test adds a Reverse template and asserts the Forward card is
  preserved while the Reverse starts new; a round-trip test drops and restores
  the Reverse card and asserts its scheduling is unchanged.
