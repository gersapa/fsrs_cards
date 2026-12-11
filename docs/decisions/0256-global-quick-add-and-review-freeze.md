---
title: "0256 — Global Quick Add and a Review-safe capture overlay"
summary: "Ctrl/Cmd+Alt+N opens Fast Add from any surface, stacks above modal dialogs, freezes Review's clock and auto-advance, and defers refresh events until it closes."
status: "Accepted"
date: "2026-12-11"
---

# 0256 — Global Quick Add and a Review-safe capture overlay

- **Status:** Accepted
- **Date:** 2026-12-11
- **Related:** ADR 0073 (Fast Add as the shell-owned capture dialog), ADR 0248
  (Quick Find's Review clock freeze), ADR 0252 (guest batches and the overlay clock hold).

## Context

Fast Add already captured a note without leaving the workbench, but its only global chord
was Ctrl/Cmd+Alt+N, it refused to open over another modal, it lived in the main window, and
a save during Review emitted `cards.changed`, which made the pane reload and reset the
visible card to its question side. The reviewer wants to add one or several simple cards
from Review, Browse, a Preview window, Import, another modal, or a detached window, and come
back to exactly the same place: same card, side, typed answer, selection, scroll, focus, and
open dialog.

Ctrl/Cmd+A was requested as the chord, but it is already native select-all in text fields
and a panel command in Browse, Media, History, and the Recycle bin. Ctrl/Cmd+Shift+A was
considered, but Chrome reserves it for tab search and Firefox for the add-ons manager.

## Decision

### Chord

- **Ctrl/Cmd+Alt+N** is the Quick Add chord. It opens from any pane, non-modal preview, or
  modal dialog.
- It avoids the chords browsers and the app already use: Ctrl/Cmd+A select-all,
  Ctrl/Cmd+Shift+A, Ctrl/Cmd+N, and Ctrl/Cmd+Shift+N.
- It rejects AltGr. On a layout where Ctrl+Alt is AltGr, the chord is ignored rather than
  stealing a typed character.
- The chord is installed once per window, including detached Dockview windows. The dialog
  portals into the pressed window's body, so a detached Review keeps its own window.

### Overlay stacking and focus

Quick Add is a shell-owned modal, not a panel. It uses a capture z-index above every
floating window and dialog, registers with the shared floating-window stack so Escape
closes only the topmost surface, and marks the rest of its document (and the main window
when a popout hosts it) inert. Closing restores focus, selection, and scroll to the opener.
The existing focus trap, drafts, save-and-stay, suggestions, media, and capture syntax are
unchanged.

### Review freeze

Review panes keep a ref-counted set of shell overlays. The first
`review.overlayOpened` freezes the card clock; the last `review.overlayClosed` restores it
with the overlay interval removed. Every auto-advance, auto-reveal, rating-key, and
navigation guard treats the hold like Quick Find. The panel is never remounted, so its card,
side, selected options, typed inputs, pending grade, and scroll stay in React state.

### Held refresh

The shell wraps the event bus for Fast Add and buffers `note.saved`, `cards.changed`, and
`media.changed` while the overlay is open. On close it releases the buffer: every saved
note keeps its own `note.saved` id for the semantic index, while the card and media
refreshes are coalesced. The released `cards.changed` carries `{ source: "capture" }`;
Review ignores that event so the visible card is not reset, and refreshes on the next
grade. Browse and other consumers refresh once after the window closes. Status hints and
errors still pass through immediately.

## Consequences

- Adding a card no longer moves the reviewer or changes the visible card side.
- Browse's logical selection and scroll survive the held refresh; e2e covers both.
- Two modals can be open at once, with only the topmost owning Escape and focus. The
  background is inert, so Tab and screen readers stay in Quick Add.
- Ctrl/Cmd+Alt+N is not a browser-reserved chord. On an AltGr layout it is unavailable
  while Ctrl+Alt produces a character; the activity-bar button and command palette remain.
- No backend, OpenAPI, schema, or scheduling change. Quick Add still creates notes through
  the existing `POST /v1/notes` path and emits the same events, only later.
