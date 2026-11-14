---
title: "0009 — Dockview workbench shell and versioned layout"
summary: "The UI must resemble VS Code: activity bar, contextual sidebar, tabs, splittable and dockable panels, and a command palette. A panel-centric architecture is…"
status: "Accepted"
date: "2026-10-31"
---

# 0009 — Dockview workbench shell and versioned layout

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

The UI must resemble VS Code: activity bar, contextual sidebar, tabs, splittable and
dockable panels, and a command palette. A panel-centric architecture is needed so features
can land independently, and the same shell must run in the browser and Tauri.

## Decision

- React 19 + Vite + TypeScript + Dockview.
- A central `PANEL_REGISTRY` is the only mapping from panel type to component. Panel
  instances are typed values with stable IDs, titles, and type-specific config; multiple
  instances are first-class.
- Panels receive `{instance}` and shared services through `PanelServicesProvider`; they
  never import another panel, the registry, Dockview, or Tauri APIs. A test enforces this.
- Cross-panel communication uses a typed event bus carrying IDs, not objects.
- The layout is a strict Zod discriminated union with a version, panels, active panel,
  serialized Dockview tree, and shell state (activity, sidebar). Unknown fields, unknown
  types, malformed JSON, and future versions fall back to the default layout.
- Layout saves are debounced 250 ms, immediate on discrete actions, flushed on unload, and
  never persist an empty layout.
- Activity bar 44px, contextual sidebar 260px, status bar 22px. `Ctrl/Cmd+K` opens the
  command palette.
- Design tokens in `tokens.css` are authoritative; components use CSS Modules and only
  token variables.

## Consequences

- Adding a panel requires a registry entry, a layout schema variant, and tests.
- Layout schema changes require a pure migration and a fixture test.
- Panels are structurally isolated; cross-panel coupling must use events or shared
  services.
- Code-splitting is deferred; the scaffold bundle is already large because of Dockview.
