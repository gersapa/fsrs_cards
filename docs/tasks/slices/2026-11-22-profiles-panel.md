---
title: "Profiles panel"
summary: "Open profile management as a dockable middle-pane panel from Home and the command palette; retire the floating profile window."
status: "Delivered"
date: "2026-11-22"
adrs: "0173"
---

# Profiles panel

## Objective

Home's **Profiles…** action opened a floating, non-modal profile window. Make profile
management an ordinary workbench panel in the middle pane, so it participates in focus,
split, popout, and the saved layout like every other management surface.

## Requirement IDs / ADRs

ADR 0173. Builds on ADR 0118 (desktop-local profiles), 0140 (panel self-registration), and
0150 (never-empty profile registry).

## In scope

- A self-registering `profiles` panel with the persisted layout schema entry.
- Home **Profiles…** and the palette's **Manage profiles…** open or focus that panel.
- The profile list, badges, actions, and action dialogs move into a shared
  `ProfileManagerBody`; the panel supplies the header, HelpButton, and portal container.
- Active rename emits `profile.renamed` so the `Local library · <name>` label updates.
- Switch keeps pausing a running set, restarting the backend, and reloading.
- Floating-window wrapper, remembered size key, and `onOpenProfiles` prop removed.
- Help, architecture, ADR, roadmap, and slice records.

## Out of scope

- Profile backend, registry, picker, lock screen, and Settings → Profile behavior.
- Any schema, migration, API, OpenAPI, or generated-client change.
- A layout version bump; existing layouts stay valid.

## Acceptance criteria

- Home → **Profiles…** shows the Profiles panel in the middle pane.
- The content is a top-aligned column about 640px wide, centered horizontally in a wider
  pane.
- Choosing it again focuses the pane instead of duplicating it.
- Switch, create, rename, password, delete, erase, and remove actions behave as before,
  with dialogs centered over the pane's document.
- Renaming the active profile updates the header and status label without a reload.
- A browser/hosted build with the panel in a saved layout shows the unavailable note.

## Verification

- `pnpm workbench:typecheck`
- `pnpm workbench:test`
- `pnpm workbench:build`
- `pnpm ci:frontend`
- `uv run pytest tests/architecture/test_documentation.py -q`
