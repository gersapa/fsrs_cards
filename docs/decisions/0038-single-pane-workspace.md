---
title: "0038 — Tab-free central workspace with splits and detached panes"
summary: "Dockview grouped panels as tabs. Opening Notes, Review, and a deck summary left a growing tab strip, and the active panel was one click away rather than the…"
status: "Accepted"
date: "2026-11-01"
---

# 0038 — Tab-free central workspace with splits and detached panes

- **Status:** Accepted
- **Date:** 2026-11-01
- **Amended by:** ADR 0071 (the activity-icon re-open clause only), ADR 0267 (the
  workspace dock bar is removed; the pane commands stay in the Commands palette).

## Context

Dockview grouped panels as tabs. Opening Notes, Review, and a deck summary left a growing
tab strip, and the active panel was one click away rather than the obvious subject of the
workspace. Users asked for a single central pane that always shows the thing they just
opened, with explicit ways to see two things at once and to move one onto another screen.

## Decision

### One panel per group, replace on open

The central area shows exactly one panel per group. Opening an activity, command, or
linked panel adds the new panel to the active group and removes the previous one, so the
new content replaces it. Panels of the same type that already exist are focused instead
of duplicated. No tab strip is rendered (the Dockview tab container is hidden).

The activity-bar close behavior is adjusted: clicking the already-active activity still
toggles its sidebar, but if that activity's panel was replaced, clicking its icon also
brings the panel back.

**Amended by ADR 0071:** activity icons now only select or collapse/expand the sidebar;
they no longer open, focus, replace, or re-open a middle pane. The panel is opened from
the activity sidebar's explicit opener instead.

Starting a session (`session.started`) focuses or opens Review, so the queue replaces the
launcher.

### Split controls

**Amended by ADR 0267:** the slim workspace bar and its icon buttons are removed; the
commands below live only in the Commands palette under Workspace.

A slim workspace bar at the top right of the central area carries:

- **Split vertically** — creates a new group to the right of the active panel, with a
  second instance of the active panel (so both sides start on the useful content).
- **Split horizontally** — the same, below.
- **Detach pane to a window** — opens the active group in its own same-origin window
  (`public/popout.html`) through Dockview's popout group, for a second monitor. A blocked
  popup puts a one-line hint in the status bar.
- **Close pane** — removes the active panel and collapses its group; disabled when only
  one panel remains.

Each group keeps one panel, so splits stay tab-free too.

### Layout persistence

Layout version 7. Migration v6 → v7 keeps only the active panel, clears the saved
Dockview tree, and lets the workbench rebuild it without tabs; any stale tabbed layout is
therefore normalized once. Splits made from now on persist through the Dockview JSON.

## Consequences

- The tab strip, its close affordances, and tab-drag moves are gone. Splitting, detaching,
  and closing are explicit controls; moving a panel between groups is not offered in this
  iteration.
- Panel components unmount when replaced, so unsaved editor content is discarded by a
  navigation. The Notes and browser editors keep their own profiles for the choices that
  matter (preview split, pane mode, dock geometry).
- Popout windows copy the workbench styles; the popout page carries a dark surface
  fallback and inherits `data-theme` from the opener.
- Review now follows a StrictMode-safe presentation request: the browser pane mounts a
  fresh Review panel every session, and a re-run of the serve effect must not discard the
  result or overwrite an answered presentation with the served one.
- Tests: unit coverage for the v6 → v7 migration; Playwright coverage for replacement,
  splits, close, detach into a popup window, and session start following into Review.
