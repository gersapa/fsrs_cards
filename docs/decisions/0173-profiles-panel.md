---
title: "0173 — Profiles panel instead of a floating profile manager"
summary: "Home's Profiles… entry and the Manage profiles… command open the Profiles panel in the middle pane; the floating profile window is retired."
status: "Accepted"
date: "2026-11-22"
---

# 0173 — Profiles panel instead of a floating profile manager

- **Status:** Accepted
- **Date:** 2026-11-22
- **Related:** 0118 (desktop-local profiles), 0140 (panel self-registration),
  0150 (never-empty profile registry).

## Context

The Home sidebar's **Profiles…** action opened a non-modal floating `ProfileManager` over
the workbench, with remembered position and size. The command palette's **Manage
profiles…** opened the same window. Every other management surface in the workbench —
settings, note types, import/export, media — is a dockable panel in the middle pane, and
the shell already gives those panels tabs-free replacement, focus-if-open, split, and
saved-layout behavior.

The floating window was the only remaining management surface outside that model. It
competed with panes for space, needed its own close and Escape handling, remembered a
device-level size key, and could not be split or restored with the layout. Profile
management is a full-width list of profiles with per-row actions, which fits the middle
pane better than a free-floating box.

## Decision

- **New panel type.** A `profiles` panel self-registers like every other panel
  (`src/panels/profiles/definition.ts`); the persisted layout schema gains the matching
  `profiles` config. Existing layouts remain valid, so the layout version does not change.
- **Entry points.** The Home sidebar's **Profiles…** and the command palette's **Manage
  profiles…** open the panel, focusing an existing pane instead of duplicating it. The
  command palette's **Switch profile…** and **Create profile…** flows are unchanged.
- **Shared body.** The list, badges, actions, and action dialogs move into
  `shell/profile/ProfileManagerBody`; `ProfilesPanel` supplies the pane header, the
  HelpButton, and the dialog portal container. The floating wrapper is removed.
- **Rename and switch.** An active rename emits `profile.renamed`, which the shell uses to
  update the `Local library · <name>` label. Switching uses the shared `switchToProfile`
  helper: pause a running set, restart the backend for the target profile, reload.
- **No new preference key.** The old device-level
  `fsrs-cards.profile-manager.size.v1` size is no longer read or written; the pane's size
  is the Dockview layout's.

## Consequences

- The Profiles surface participates in the saved layout and in Dockview split, popout, and
  focus-if-open behavior like any other panel.
- Closing the surface is the pane's own close control; Escape no longer dismisses the
  manager (Escape still closes an action dialog, via the capture-phase dialog listener).
- A stored floating-window size is ignored and can be left in browser storage.
- The `profile-manager-*` test IDs stay on the action dialogs; the surface itself is
  `profiles-panel` / `activity-profiles`.
- No API, schema, or storage change.
