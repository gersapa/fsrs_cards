---
title: "0253 — Review card-action access keys"
summary: "U, B, and R run Undo grade, Bury card, and Reschedule only while the Card actions menu is open on its Card tab, and only while each action is available."
status: "Accepted"
date: "2026-12-10"
---

# 0253 — Review card-action access keys

- **Status:** Accepted
- **Date:** 2026-12-10
- **Related:** ADR 0028 (review card-actions menu), ADR 0104 (tabbed review
  actions), ADR 0163 (capture shortcuts), ADR 0086 (browser-reserved chords)

## Context

**M** already opens and closes the Review **Card actions** menu. Every action still
needs arrow travel once it is open, so a learner who knows what they want cannot
go straight to it. Desktop menus solve this with an underlined access key, and the
same gesture is natural here: **M**, then a letter.

The open question is scope. A bare letter elsewhere on the card surface would be
invisible: a stray **U** could undo a grade with no menu on screen to explain it,
and letters may also be configured rating keys or typed answers. The menu is the
one place where the learner can see the action list and the letter next to it.

## Decision

- **Only while the Card actions menu is open**, and only on the **Card** tab's main
  view. Note, Deck, Media, and the Assistant sub-view keep arrows and Space/Enter.
- **U** runs Undo grade, **B** runs Bury card, and **R** runs Reschedule. These
  letters are free: F/P/M/S already belong to the card-tool menus (`S` toggles the
  stats panel even while a menu is open), so Suspend gets no key in this slice.
- **The underline appears only while the action is enabled.** Undo needs a grade,
  and Reschedule is disabled for new cards; a disabled action does nothing and
  shows no letter. The underline is a promise, not decoration.
- **Delete card has no key.** Even with the existing two-step confirm, an
  irreversible action should not sit one letter away from the menu's focus.
- **Activation is identical to a click:** the menu closes and the same handler
  runs. Undo restores the ungraded card and removes the history trail entry, so the
  result is visible on the card rather than silent.
- **No global binding is added.** With the menu closed, U, B, and R remain unbound,
  so nothing collides with rating keys or text entry. Alt+B (bury) and Alt+H
  (review history) keep their existing global meanings.
- The resolver is a pure model (`cardActionsMenuModel.ts`), and the menu's own
  keydown handles the letters; the Review capture-phase listeners never see them.

## Consequences

- The menu's `M` gesture becomes a two-key path for its three most common actions,
  with no change to mouse behavior or to the existing arrow/Space/Enter navigation.
- The accessible name of a row is unchanged; the letter is an inline span and the
  button also carries `aria-keyshortcuts`.
- Other tabs and destructive actions can add keys later under the same rule, but
  each addition must pick a letter that does not collide with F/P/M/S.
- Help pages state that these keys live inside the open menu; they are not listed
  as global shortcuts.

## Alternatives considered

- **Bare U/B/R anywhere in Review.** Rejected: invisible undo, and collisions with
  configurable rating keys and typed answers.
- **Alt+letter access keys.** Rejected: Alt+B and Alt+H are already global chords,
  so the set would be inconsistent.
- **Type-ahead focus instead of activation.** Rejected: it saves nothing over the
  arrows and would not be a fast path.
