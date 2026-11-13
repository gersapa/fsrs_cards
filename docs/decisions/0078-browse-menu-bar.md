---
title: "0078 — Browse menu bar and detached-pane overlays"
summary: "Anki's Browse window carries a full menu bar — Edit · View · Notes · Cards · Go · Help — built from qt/aqt/forms/browser.ui and wired in…"
status: "Accepted"
date: "2026-11-05"
---

# 0078 — Browse menu bar and detached-pane overlays

- **Status:** Accepted
- **Date:** 2026-11-05
- **Related:** ADRs 0036 (card browser), 0038 (single-pane workspace and popouts),
  0039 (embedded card editor), 0066 (row keyboard and context menu), 0071 (activity icons).

## Context

Anki's Browse window carries a full menu bar — **Edit · View · Notes · Cards · Go · Help** —
built from `qt/aqt/forms/browser.ui` and wired in `qt/aqt/browser/browser.py`, with about
forty-five commands. Our Browse pane instead spread comparable actions across a crowded
toolbar, a selection bar, and a right-click menu; there was no single place to discover
them, and a pane detached into its own Dockview popout window had no menu at all. The
workbench deferred a global File/Edit/View/Help bar "until real commands exist"; a
pane-local Browse menu is the first place where a full command set genuinely exists.

This ADR also records why several existing overlays failed in a detached pane: they
portaled to the main document's `document.body`, so a popout showed them in the opener
window.

## Decision

### One menu button, two panes

The Browse toolbar starts with a **☰ Browse** button (the user's chosen layout over a
full-width menu strip). It opens a popover inside the pane:

- a left column lists the seven menus (Edit, View, Notes, Cards, Go, Assistant, Help);
- a right column shows the active menu's items, with headings, separators, shortcuts,
  right-aligned hints, and check/radio states;
- submenus (Saved Searches, Sort By, Columns, Editor Layout, Export, Flag, Priority,
  Retention) replace the right column and add a `‹ Back` row.

The popover is absolutely positioned inside the panel and **never portaled**, so Dockview's
popout DOM adoption carries it into the detached window. Geometry and listeners use the
menu bar's owning `document`/`window`.

### Menu contents

Anki commands map to existing handlers where they exist. Items without an implementation
are shown disabled with a `soon` hint and a tooltip reason, following the repo convention
for planned actions: Select Notes, Create Filtered Deck, Cards/Notes mode, Full Screen,
Zoom, Clear Unused Tags, Change Note Type, Find Duplicates, Find & Replace, Grade Now,
Reposition. The reasons are real gaps (no notes-mode projection, no filtered-deck store,
no bulk rewrite or duplicate search endpoints, no direct grade path, no new-card
positioning, tag deletion).

Newly built in this slice: Invert Selection, Add Tags…, Remove Tags…, Change Deck…,
Priority and Retention submenus, Manage Note Types (opens the Note Types pane), Toggle
Sidebar (the filter sidebar), Close Pane, a Keyboard Shortcuts dialog, and panel jumps
(Quick Search, Assistant, AI Inbox, Related notes). Our own capabilities that Anki lacks —
Live/Match case/Semantic search, Saved Searches, Sort/Columns, editor layout and floating
window, Review Set Now, assistant actions — are surfaced alongside the Anki commands.

### Keyboard

The menu is fully keyboard operable: Up/Down move, Right/Enter enters items or a submenu,
Left/Escape goes back a layer then closes, Escape restores focus to the trigger, disabled
items are skipped. Alt mnemonics are not implemented because Chromium reserves Alt+E/V/H.

Shortcut chords the browser owns are not bound (Ctrl+W, Ctrl+P/N, Ctrl+D/E/J/K,
Ctrl+Shift+A/D/I/N/S, F1, Ctrl+1–7, Ctrl+0/=/-, Ctrl+E). Anki-compatible safe chords are
kept (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y, Ctrl+A, Ctrl+F, Ctrl+Shift+F, Ctrl+Shift+L,
Ctrl+Alt+S) and the rest are moved to Alt-safe chords: flags Ctrl+Alt+1–6, mark
Ctrl+Alt+K, add/remove tags Ctrl+Alt+T / Ctrl+Alt+Shift+T, change deck Ctrl+Alt+D,
suspend Ctrl+Alt+J, bury Ctrl+Alt+B, card info Ctrl+Alt+I, help Ctrl+Alt+H. Menu items show
a shortcut only when it is bound.

### Detached-pane overlays

`shell/portalTarget.ts` adds `ownerDocumentOf`, `ownerWindowOf`, and `portalTargetOf`.
`BrowseRowMenu`, `EditorWindow`, and the shared `ContextMenu` accept a container element
and portal/listen/measure through that element's owning document and window;
`BrowsePanel` passes its root. Message boxes use the owning window's `confirm`. Dialogs and
the new menu stay inside the panel, so `position: fixed` resolves against the popout.

### Shell additions

`pane.openRequested { type }` lets a panel ask the shell to focus or open another pane
(used for Manage Note Types) without importing the registry, and `palette.openRequested`
opens the command palette from the Help menu.

## Consequences

- A detached Browse pane keeps its menu, its row menu, and its editor window in its own
  window; the opener window no longer shows overlays from the popout.
- The toolbar keeps its existing controls: the menu is additive for discoverability.
- Planned Anki features stay visible but disabled, so gaps are explicit.
- Shortcut differences from Anki are deliberate and documented in `docs/help/browse.md`.
- Pure menu and shortcut models (`browseMenuModel.ts`, `browseShortcuts.ts`) are unit
  tested; a Playwright spec covers keyboard use, dialogs, planned items, shortcuts, and a
  detached popout.
