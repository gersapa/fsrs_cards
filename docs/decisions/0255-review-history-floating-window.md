---
title: "0255 — Review history as a movable floating window"
summary: "The shared Review history dialog becomes a non-modal draggable window, bottom-anchored 20px above the Review pane's lower edge, with Escape closing it before Review's card hierarchy."
status: "Accepted"
date: "2026-12-11"
---

# 0255 — Review history as a movable floating window

- **Status:** Accepted
- **Date:** 2026-12-11
- **Related:** ADR 0231 (Review history footer and side cue), ADR 0254 (Review history
  forgetting curve), ADR 0104 (floating Deck Options), ADR 0127 (preview windows close on
  Escape), ADR 0133 (floating Note Editor preview), ADR 0200 (Review Focus/Theater).

## Context

The shared Review history dialog (Alt+H, the Card actions menu, Browse, Quick Search, and
the note editor) opened as a centered modal with a full-window scrim. On the Review surface
that placement covers the card, cannot be moved aside for comparison, and blocks the card
behind it. Escape normally closes the modal through its focus trap, but when focus lands on
a non-focusable part of the dialog — after clicking a table row, for example — the key
bubbles past the dialog to Review's window handler, so Review may abandon the card instead
of closing history.

The workbench already has `FloatingWindow`, a non-modal draggable and resizable surface
used by Deck Options, Quick Find, the Note Editor preview, and the Theater review surface.
It registers a document-level Escape stack and stops the event before the hosting panel's
window-level handlers, which is exactly the precedence history needs.

## Decision

- **One shared floating window.** `ReviewHistoryDialog` renders through `FloatingWindow`
  with `modal={false}`, `surfaceRole="dialog"`, and the same title, close, and Help controls
  as the other workbench windows. The table, Next row, card timeline, and forgetting curve
  keep their existing markup and test IDs.
- **Anchor to the opener.** A new optional `source` on
  `reviewHistory.openRequested` names the surface (`review`, `browse`, `quick-search`,
  `note-editor`). A Review opener anchors the window's bottom edge **20px above the visible
  Review pane's lower edge** and centres it horizontally on that pane. The other openers
  anchor to the bottom of the app window so a history window is never left floating in a
  place unrelated to its opener.
- **Shared geometry.** `floatingWindowGeometry.anchoredFloatingBox` computes the
  bottom-anchored box from the same size limits as `initialFloatingBox` and clamps it
  through `clampFloatingBox`; `FloatingWindow` gains an optional `initialPlacement` that
  selects it. Drag and resize rules are unchanged.
- **Escape belongs to the window.** The document-level stack in `FloatingWindow` closes the
  topmost window and calls `stopImmediatePropagation`, so when history overlaps Review the
  first Escape closes history even if focus is in the card behind. A later Escape reaches
  Review's own hierarchy.
- **Follow the displayed card.** A Review-opened window is bound to its `panelId` and
  subscribes to `review.cardShown`, which the Review pane emits whenever its displayed card
  changes (grade + Next, or entering/leaving a past-card peek). The window switches to that
  card and reloads its rows, Next row, retention, and curve. It also refreshes the current
  card on `review.submitted` and `review.undone`, so the just-written repetition appears
  immediately even while the Next-card pause keeps the card on screen. Other openers stay
  pinned to the card they opened on.
- **No remembered geometry.** Every open re-anchors to the 20px gap the user asked for;
  the window is movable only for the current open. This avoids a remembered drag silently
  defeating the anchor on the next Alt+H.

## Alternatives rejected

- **Keep the centered modal and add drag:** still blocks the card behind and keeps the
  focus-dependent Escape failure.
- **Remember the last position:** the next Alt+H would no longer open at the requested
  20px gap, which is the behaviour the user relies on.
- **A bespoke drag implementation inside the dialog:** duplicates the stack, clamping, and
  resize rules already tested in `FloatingWindow`.

## Consequences

The dialog is no longer `aria-modal`; Review and its shortcuts remain reachable while it is
open. Panels that open it pass a source string and, from Review, their pane ID. The window
follows that pane's displayed card and refreshes on a grade or undo of the card it shows.
No API, schema, migration, or write path changes. The 20px anchor is
measured once at open; a later window resize clamps the box inside the viewport rather than
re-anchoring it.
