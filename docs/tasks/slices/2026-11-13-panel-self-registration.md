---
title: "Panel self-registration"
summary: "One definition per panel, a glob-built registry, derived panel types, and layout-schema and import-boundary guards."
status: "Delivered"
date: "2026-11-13"
adrs: "0140"
schema: "42"
---

# Panel self-registration

## Outcome

ADR 0140 removes the central panel list. Each of the 21 panel directories now has a
`definition.ts` that declares its type, title, default config, and lazy component, and
augments `PanelTypeMap` and `PanelConfigMap` in `shell/panelTypes.ts`. `panelRegistry.ts`
builds `PANEL_REGISTRY` from `import.meta.glob` and derives `PANEL_TYPES`; duplicate or
missing definitions throw. `shell/types.ts` re-exports the derived contracts, so consumers
keep their existing imports.

The registry test checks that every panel directory has exactly one definition, every
definition has a matching type, and the persisted layout schema covers the same types.
The panel-import boundary test continues to pass.

## Evidence

- 21 `definition.ts` files; `PANEL_TYPES` derived from the glob.
- Full workbench suite: 850 tests across 109 files.
- Registry and panel-import tests: 7 passed.
- `pnpm workbench:typecheck` and `pnpm workbench:build` pass.
- Shell-boot E2E passes against a fresh Vite server.
- No schema or API change.
