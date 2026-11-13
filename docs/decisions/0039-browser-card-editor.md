---
title: "0039 — Embedded card editor in the browser"
summary: "ADR 0036 gave the browser a read-only preview of the selected note and routed editing to the full Notes panel. Users asked for the same new/edit window inside…"
status: "Accepted"
date: "2026-11-01"
---

# 0039 — Embedded card editor in the browser

- **Status:** Accepted
- **Date:** 2026-11-01
- **Supersedes in part:** ADR 0036 (the browser's read-only note preview pane).

## Context

ADR 0036 gave the browser a read-only preview of the selected note and routed editing to
the full Notes panel. Users asked for the same new/edit window inside the browser, at the
bottom or on the right, with a draggable border, a 60% starting share of the workspace,
and a collapsible pane — while keeping the possibility that the browser editor diverges
from the full-size window later.

## Decision

### Shared editor, separate component

The Notes editor implementation moved from `panels/notes/NotesPanel.tsx` into
`noteEditor/NoteEditor.tsx` (with its dialogs and CSS). `NotesPanel` is now a thin panel
wrapper, and the browser renders a new component, `panels/browse/BrowserEditCard.tsx`,
that embeds the same `NoteEditor`. The browser component is the place for future
browser-only differences; today it is a faithful copy of the new/edit window, driven by
props (`noteId`, `previewPosition`).

`NoteEditor` accepts `noteId`, `embedded`, and `previewPosition` in addition to the Notes
panel's `instance`. Embedded editors do not register as dockview panels, keep their own
state, and respond to `note.edit` like the full editor.

### Browser pane geometry

- The pane is a child of the browser's table workspace. It starts **open at 60%** of the
  available height, docked at the **bottom**, and spans the full width of the table area.
- **Dock right** moves it to the right of the table with a vertical border; **Dock
  bottom** returns it below. A 6px separator between table and editor is draggable
  (pointer) and keyboard-adjustable (Arrow keys), clamped to 25–80%.
- **Hide** collapses the pane. An always-visible pane icon in the browser's top search row
  (next to Columns) toggles the editor, so a collapsed pane can always be restored even
  when the selection is empty; the selection bar's **Edit** is a second way back. Selecting a row loads that note into the editor; **New note** starts a
  new one.
- The open state, dock, and size persist per browser profile under
  `fsrs-cards.browse.editor-pane.v1`. The previous `left` dock was replaced by `right`; a
  stored `left` value falls back to `bottom`.
- **Detach** asks the shell (`editor.detachRequested`) to open that note in a Notes panel
  in a new split beside the browser, so the editor leaves the browser area. That pane can
  then use the workspace's detach-to-window control (ADR 0038).
- **Window** (in the editor's top bar) or the blue window icon in the browser's top search
  row opens the same editor as an in-app floating window: draggable by its title bar,
  resizable from its corner, on top of the browser, closed with × or Escape. It is not a
  second dockview pane and not an OS popout; closing it returns to the browser with the
  browse state intact. It is rendered through a portal so the browse pane's overflow
  cannot clip it, and its embedded Open/Preview dialogs stay reachable. Opening the
  floating window collapses the embedded pane; closing it restores the pane only when it
  was visible before. The host **Editor** toggle was removed from the editor bar — the
  always-visible pane icon in the browser's top search row is the single show/hide
  control.

### Stacked preview when docked right

The right dock is narrow and tall, so the editor lays out vertically: the fields and
editor toolbar sit on top, the Front of the Card / Back of the Card preview sits below,
and a horizontal separator between them is draggable and keyboard-adjustable. The preview
keeps the same 20–70% range, now as a height. Docked at the bottom, the editor keeps the
standard side-by-side preview.

## Consequences

- No backend, schema, or layout-schema change (the browser editor's geometry is stored
  outside the workbench layout).
- Unsaved edits are lost when the browser editor is remounted (new selection that changes
  `BrowserEditCard`'s key, New note, or detach). Save before switching notes. This matches
  the Notes panel's explicit Save model.
- Every note action remains in the editor; the browser's action bar still handles cards
  and notes at the table level.
- Tests: Vitest covers the pane preferences and normalization; Playwright covers loading a
  row into the editor, collapsing and reopening the pane, docking right (horizontal
  preview divider) and bottom, and detaching into a split Notes pane. The existing Notes
  editor suite continues to run against the extracted `NoteEditor`.
