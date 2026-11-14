---
title: "0071 — Activity icons toggle the sidebar only"
summary: "The fixed activity rail used each icon for two jobs: selecting the contextual sidebar and opening/focusing/replacing that activity's dockview panel. It also…"
status: "Accepted"
date: "2026-11-05"
---

# 0071 — Activity icons toggle the sidebar only

- **Status:** Accepted
- **Date:** 2026-11-05
- **Partially supersedes:** ADR 0038 (the re-open clause only; the tab-free single-pane
  and split decisions remain).
- **Amends:** ADR 0009 (activity-bar behavior).
- **Related:** ADR 0067, `docs/architecture/workbench.md`.

## Context

The fixed activity rail used each icon for two jobs: selecting the contextual sidebar and
opening/focusing/replacing that activity's dockview panel. It also reset the Overview and
Review scopes on selection. Re-clicking the active icon usually collapsed the sidebar, but
if the activity's pane had been replaced it first brought that pane back; re-clicking a
collapsed icon reopened the sidebar **and** focused the activity's pane. The active icon
lost its highlight while the sidebar was collapsed.

The user chose the strict VS Code-style norm: icons manage navigation only, the middle
pane is user work, and the selected activity is independent of whether its sidebar is
visible. Because icon clicks would no longer open panels, every panel had to keep an
explicit route.

## Decision

- `resolveActivityClick` has two outcomes: `collapse` when the active icon is clicked
  while the sidebar is open, and `select` otherwise. `select` only sets the activity and
  opens the sidebar; it never opens or focuses a panel and never re-scopes Overview or
  Review.
- The active icon always carries `aria-current="page"` and its accent highlight;
  `aria-expanded` reflects sidebar visibility. A collapsed selected icon only reopens the
  sidebar.
- The Notes shortcut is a pane action, not an activity. It uses `aria-pressed` (and
  `data-active`) rather than a second `aria-current`.
- Activity sidebars own explicit openers. Non-Decks activities render
  `Open <PANEL_REGISTRY title> panel`; Decks renders **Open Overview panel** in its Study
  Mode `⋯` menu, which opens/focuses Overview without changing its scope.
- `openPanelOfType` focuses an existing live panel of the type anywhere in the dock,
  otherwise adds one. It is used by sidebar openers and singleton palette commands.
  Splitting remains the explicit way to create a second instance. The palette's singleton
  `Add X panel` labels become `Open X panel`; **Add Notes panel** remains a genuinely new
  editor.
- Orphan audit: every panel has a non-icon route. The only pre-existing unreachable panel
  was `deck-summary`; add **Open deck summary** to the per-deck context menu, backed by a
  `deck.summaryRequested` event and a config-aware focus-or-add handler.
- No layout schema or version change. A fresh profile still opens Home + sidebar +
  Welcome.

## Consequences

- Activity icons can no longer destroy or replace an unsaved editor, a split, or a
  scoped Overview. Users open the companion pane from the sidebar's explicit control.
- The selected icon remains visible while the sidebar is hidden, so it is clear which
  sidebar will reopen.
- Scope changes now happen only through explicit controls (`All decks`, Overview's
  **← All Decks**, review setup, session actions).
- The Decks sidebar gains a non-scope-changing Overview opener; the deck context menu
  gains a summary opener; Note Types and Quick Search get palette commands.
- Tests that encoded "icon opens panel" must select the activity and then use the
  sidebar opener; the shared e2e helper makes that the standard pattern.
- Event-driven opens (`overview.scopeRequested`, `review.requested`, session start, note
  and transfer requests) are unchanged: only activity-icon clicks are constrained.
