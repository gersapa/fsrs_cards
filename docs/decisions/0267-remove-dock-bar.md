---
title: "0267 — Remove the workspace dock bar"
summary: "The 28px bar and four pane icon buttons above the central area are removed; split, detach, and close pane stay available from the Commands palette."
status: "Accepted"
date: "2026-12-16"
---

# 0267 — Remove the workspace dock bar

- **Status:** Accepted
- **Date:** 2026-12-16
- **Related:** ADR 0038 (tab-free central workspace with splits and detached panes),
  ADR 0071 (activity icons manage sidebars only)

## Context

ADR 0038 placed Split vertically, Split horizontally, Detach pane to a window, and Close
pane in a slim workspace bar at the top right of the central area. Those four commands
also exist in the Commands palette under Workspace, so the bar duplicated the palette and
added a 28px strip of chrome between the app header and the active pane. The buttons saw
no use.

## Decision

Remove the workspace dock bar and its four icon buttons from the workbench shell. The
central Dockview area sits directly under the app header. Split pane vertically, Split
pane horizontally, Detach pane to a window, and Close pane remain available only from the
Commands palette under Workspace; their behavior and persistence are unchanged.

## Consequences

- The middle pane begins flush under the 36px header and gains the 28px height the bar
  held.
- Pane layout actions take an extra step (open Commands and run the command); no visible
  icon button remains for them.
- ADR 0038's workspace-bar clause is superseded; its split, detach, and close semantics
  still apply.
