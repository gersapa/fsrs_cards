---
title: "0104 — Tabbed Review card actions and a floating Deck Options window"
summary: "ADR 0028 introduced a two-section Review card-actions popover (Card and Note); ADR 0051 added a Deck section below Note and an Audio section, with Deck options…"
status: "Accepted"
date: "2026-11-09"
---

# 0104 — Tabbed Review card actions and a floating Deck Options window

- **Status:** Accepted
- **Date:** 2026-11-09

## Context

ADR 0028 introduced a two-section Review card-actions popover (Card and Note);
ADR 0051 added a Deck section below Note and an Audio section, with Deck options
routed through `deck.optionsRequested`. The shell serves that event by adding a
Dockview pane, which replaces and unmounts the Review pane. The menu also grew
into one scrolling list: the Deck section sat below the 420 px fold, so the card's
deck options were not discoverable without scrolling.

The reviewer needs to change deck scheduling while staying on the card. Opening a
deck options pane that unmounts Review loses the card, its answer side, and its
timer; returning remounts the panel from scratch. The menu itself also needs to
scale as per-card actions accumulate.

## Decision

### Tabbed actions

The Review card-actions popover becomes a `role="dialog"` with a `role="tablist"`
of four tabs: **Card**, **Note**, **Deck**, and **Media**. Each tab renders one
`role="tabpanel"`; the strip is fixed and only the selected panel scrolls. The
frame keeps a fixed height (the taller Card tab) so switching tabs does not resize
the popover. ArrowLeft/ArrowRight wrap, Home/End jump, and focus lands on the
selected tab when the popover opens.

- **Card** keeps flags, bury, reset, reschedule, suspend, card info, previous card
  info, forget (placeholder), priority, retention, and delete.
- **Assistant** becomes a sub-view of Card (Explain this card, Rewrite for clarity,
  Back), matching the existing Priority/Retention sub-view pattern.
- **Note** keeps edit, mark, bury, suspend, create copy, change note type
  (placeholder), and delete.
- **Deck** lists **Options** first. The tab is structured for further deck actions.
- **Media** holds the existing six audio placeholders.

The old `role="menu"`/`menuitem`/`menuitemradio` semantics are replaced by tabs,
plain action buttons, and `radiogroup`/`radio` for the priority and retention
choices.

### Floating Deck Options

The Deck tab's **Options** emits `review.deckOptionsRequested
{ deckId, panelId }`. The shell opens a `deck-options` instance with
`createPanelInstance` inside a new shell-owned `FloatingWindow`:

- It is an in-app overlay portaled into the Review pane's owning document, so a
  detached Review pane keeps its window in that popout.
- Drag the header to move, drag the corner to resize, and close with × or Escape.
  A transparent backdrop blocks pointer interaction with the reviewer, and Tab
  focus stays inside the window.
- The instance is ephemeral: it is not added to the pane list and never reaches
  the saved Dockview layout.
- Closing clears the window, focuses the same Review pane, and emits
  `review.repetitionRestartRequested { panelId }`. If the Review pane is gone, the
  overlay closes without emitting.

Deck-row **Options** keeps `deck.optionsRequested` and the normal Dockview Deck
Options pane.

### Repetition restart

While the floating window is open, Review suppresses auto-advance and its
reveal/rating key handlers. On close it fully restarts the current repetition:

- Return to the question side, clear typed input, multiple-choice selection, and
  reminders, and reset the clock to zero.
- An answered multiple-choice recognition presentation is re-served, because its
  recorded answer cannot be undone and the question side must become answerable
  again. Stale in-flight serves are ignored.
- Preset options are re-fetched so timer and auto-advance edits made in the window
  apply on return, and focus returns to **Show answer**.

The drag/resize geometry is shared with the Browse card editor through
`src/shell/floatingWindowGeometry.ts`; the shell window chrome lives in
`src/shell/FloatingWindow.tsx`.

## Consequences

- No schema, API, or scheduling change. `deck.optionsRequested` is unchanged, and
  the two new events are workbench-only.
- The floating window never enters `api.toJSON()`; a reload does not restore it.
- The Deck section is reachable in one click instead of being below the scroll fold.
- `DeckOptionsPanel` is reused as-is; the shell supplies its instance config and
  services.
- Tests cover tab roles/order, floating geometry, open/close, drag/resize, timer
  restart, and multiple-choice re-serving.

This amends the two-section-popover clause of ADR 0028 and the Deck-section entry
and shell-routing clause of ADR 0051. The rest of both ADRs remains in force.
