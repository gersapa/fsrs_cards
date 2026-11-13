---
title: "0140 — Panel self-registration"
summary: "Each panel directory declares its own type, config, and lazy component; the registry is built from a Vite glob instead of a central list."
status: "Accepted"
date: "2026-11-13"
---

# 0140 — Panel self-registration

- **Status:** Accepted
- **Date:** 2026-11-13
- **Related:** ADR 0138 (workstream parallel delivery)

## Context

The workbench had 21 panels listed in three central places: the `PANEL_TYPES` array and
config union in `shell/types.ts`, and the `PANEL_REGISTRY` object in
`shell/panelRegistry.ts`. Every new panel or config change edited those shared files, which
made independent panel work collide. The panel-import boundary test already established
that panels do not import each other or the registry.

## Decision

- `shell/panelTypes.ts` holds empty `PanelTypeMap` and `PanelConfigMap` interfaces.
  `PanelType`, `PanelInstance`, `PanelProps`, and `PanelDefinition` are derived from them.
- Every `src/panels/<dir>/definition.ts` exports one `definition` with its `type`, `title`,
  `defaultConfig`, and a `lazyPanel` component, and augments `PanelTypeMap` and
  `PanelConfigMap` with its own config interface. The definition lives beside the panel it
  declares.
- `panelRegistry.ts` builds `PANEL_REGISTRY` from
  `import.meta.glob("../panels/*/definition.ts", { eager: true })`, rejects duplicate or
  missing definitions, and derives `PANEL_TYPES` from the registry. There is no central list
  of panel types.
- Definition modules are eager and small; panel components remain behind `lazyPanel`, so
  the initial bundle does not import heavy panels.
- The persisted layout schema in `shell/layout/schema.ts` remains a separate contract.
  `tests/registry.test.ts` fails when a panel directory has no definition, a definition has
  no matching registry entry, or the layout schema does not cover the same types.
  `tests/panelImports.test.ts` continues to enforce the panel import boundary.
- Adding a panel now edits its own directory plus the layout schema; it no longer edits a
  central type union or registry list.

## Consequences

- Independent panel work no longer serializes on shared registry files.
- Duplicate or missing definitions fail at startup and in the registry test instead of
  silently disappearing from the UI.
- The layout schema is the remaining central entry per panel, because persisted layouts
  need an explicit discriminated union; the sync test makes forgetting it a failure.
- The registry depends on Vite's `import.meta.glob`. The workbench and Vitest both use Vite,
  so this is not a new runtime dependency.
