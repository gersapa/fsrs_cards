---
title: "0066 — Browser row keyboard navigation and context menu"
summary: "The Browse table accepted click, Ctrl-click, and Shift-click, plus two keys on a focused row: Enter and Space. Every row carried tabIndex={0}, so Tab walked…"
status: "Accepted"
date: "2026-11-04"
---

# 0066 — Browser row keyboard navigation and context menu

- **Status:** Accepted
- **Date:** 2026-11-04
- **Related:** ADRs 0036 (card browser), 0039 (embedded card editor), 0063 (drag updates),
  0065 (drag confirmation and history).

## Context

The Browse table accepted click, Ctrl-click, and Shift-click, plus two keys on a focused
row: Enter and Space. Every row carried `tabIndex={0}`, so Tab walked through all 100 rows
of a page; Arrow keys did nothing; selection could not be extended from the keyboard; and
the row actions were reachable only from the selection bar. Ctrl-click worked in code but
rows are `draggable`, so a modifier-click that moved a pixel could start a drag and never
deliver the click. There was no right-click menu anywhere in the browser (only the Quick
Search panel had one).

Users coming from Anki or any file/list table expect arrow navigation, Shift-extension,
modifier-click on separated rows, and a context menu on the row.

## Decision

### Roving focus and keyboard navigation

Exactly one row is a tab stop (`focusedCardId`, falling back to the selected row and then
the first row). One handler on the table implements:

| Key | Modifier | Result |
|---|---|---|
| ArrowUp/Down | — | Focus and select one row; anchor = focus |
| ArrowUp/Down | Shift | Selection becomes the anchor→focus range |
| ArrowUp/Down | Ctrl/Cmd | Focus moves only; selection, anchor, and editor unchanged |
| Home/End | any | First/last row with the same three modes |
| PageUp/PageDown | any | Move by the visible page step with one row of overlap |
| Space | — | Toggle the focused row |
| Enter | — | Open the focused row in the embedded card editor |
| Escape | — | Clear selection and anchor, keep focus |
| Ctrl/Cmd+A | — | Select the current page |
| Delete | — | Delete the selected notes behind the existing confirmation |
| Shift+F10 / Menu | — | Open the row menu on the focused row |

Ctrl/Cmd takes precedence over Shift. `Delete` stays behind the existing confirmation and
is a no-op while busy. Down at the last row of a page stops there; pages still change with
the pager.

Keyboard selection defers the embedded editor's note swap by 250 ms so continuous arrow
browsing does not remount the editor (and refetch its note) on every key; clicks and Enter
apply immediately.

Drag start is suppressed while Ctrl/Meta/Shift is held, so a modifier-click is always a
selection gesture.

### Row context menu

Right-click opens a portaled menu at the cursor, clamped to the viewport and flipped above
the cursor when it would overflow the bottom. Right-clicking an unselected row selects it;
right-clicking a row inside the selection keeps the multi-selection. Actions apply to the
whole selection.

Sections: **Open** (Edit note, Edit in Notes panel), **Cards** (Suspend, Unsuspend, Bury,
Unbury, Reset cards…, Set due date…, Flag ▸, Card info), **Notes** (Mark/Unmark notes,
Create copy), **Output** (Export ▸ — JSON, CSV full, CSV simple — Find related notes, Ask
assistant), and **Delete notes…**. Inapplicable entries are disabled with a hint: Suspend
when everything is suspended, Unsuspend when nothing is, Reserve for bury, Set due date when
every card is new, note-level actions unless exactly one note is selected, and everything
while a bulk request is running. Submenus are in-menu views (Flag radios checked from the
shared flag, none when mixed; Export formats). The menu keeps a roving focus: arrows move
between enabled items, Right opens a submenu, Left/Back returns, Enter/Space activates,
Escape closes; Escape and in-browser actions restore focus to the originating row, while
outside clicks, scrolling, and actions that switch panels do not.

The menu reuses the existing client methods: bulk flag, per-card suspend/unsuspend/bury/
unbury/reset/due-date, per-note mark, note copy (fetching the note so multiple-choice
options are copied), selection export, and read-only card facts.

### Accessibility

The table is `role="grid"` with `aria-multiselectable`, rows `role="row"` with
`aria-selected`, cells `role="gridcell"`, and headers `role="columnheader"`. Rows carry
`scroll-margin-block` so keyboard scrolling clears the sticky header.

Pure logic (key→target, page step, range/toggle selection, menu model, menu focus, menu
placement) lives in `browseNavigation.ts` and `rowMenuModel.ts` and is unit tested.

## Consequences

- The table has one tab stop instead of one per row; Tab no longer walks the page.
- Enter now opens the embedded editor for the focused row (it previously requested the
  Notes panel), matching the documented behavior.
- No backend, OpenAPI, or schema change: every action already existed.
- Ctrl-click on macOS remains the OS secondary click, so Cmd-click is the multi-select
  modifier there.
- `role="grid"` replaces the implicit table role; the explicit row/gridcell/columnheader
  roles keep role-based selectors working.
- The editor can lose unsaved edits when the selection changes (unchanged), but arrow-key
  browsing no longer multiplies that risk through remounts.
