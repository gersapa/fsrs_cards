---
title: "0068 — Sidebar row context menus and pin undo/redo"
summary: "The Decks sidebar exposed deck actions through a hover-revealed cog on every deck row, while pinned rows used a right-click menu with only Open in Browser. The…"
status: "Accepted"
date: "2026-11-05"
---

# 0068 — Sidebar row context menus and pin undo/redo

- **Status:** Accepted
- **Date:** 2026-11-05
- **Relates to:** ADR 0056, ADR 0057, ADR 0067, `docs/architecture/workbench.md`.

## Context

The Decks sidebar exposed deck actions through a hover-revealed cog on every deck row,
while pinned rows used a right-click menu with only **Open in Browser**. The user asked for
one consistent right-click context menu on all row kinds (decks, pinned decks, tags, and
Today buckets), retired the deck cog as redundant, and asked for Undo/Redo on pin changes
because an accidental unpin is hard to recover.

## Decision

- A right-click context menu is the row action surface across the Decks sidebar:
  - Deck rows keep the full deck menu (Pin/Unpin, Rename, Options, Open in Browser,
    Export, Import, Delete, Reset deck). The per-row cog and its unused options popover
    are removed; the menu opens at the pointer.
  - Pinned rows offer Open in Browser, Unpin deck, Undo, and Redo.
  - Tag rows offer Open in Browser on `tag:<path>`.
  - Today rows offer Open in Browser on the bucket query.
- Menus are portaled to the document body and close on Escape, an outside pointer press,
  scroll, or resize. One `ContextMenu` component serves the sidebar row menus.
- Pin changes are recorded in a session-local undo/redo history (last 50 changes) in the
  deck-tree provider. Every pin and unpin, whether from a deck row menu or the pinned
  row's pin icon, is undoable and redoable. The history is not persisted; it belongs to
  the mounted sidebar session.
- Undo/Redo is available both in the pinned row menu and in the Pinned section header's
  `⋯` menu, so it remains reachable after the last pinned row disappears.

## Consequences

- The deck table no longer reserves an action column; only the Pinned rows append the
  20px pin-icon column.
- Empty Pinned state now points at the right-click menu rather than the cog.
- No API, schema, or contract change. Pin persistence remains the profile-local
  `fsrs-cards.deck-pins.v1` list; only the history is ephemeral.
- Rows no longer advertise a visible action button, so row actions depend on right-click
  discoverability; the Pinned hint and documentation name the gesture.
