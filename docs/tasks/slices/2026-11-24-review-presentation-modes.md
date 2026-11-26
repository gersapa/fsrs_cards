---
title: "Review Focus and Theater modes"
summary: "Add session-only Focus and Theater modes to Review: a fixed full-window surface or a centered, movable, resizable borderless window over a configurable scrim, with F/T and palette activation."
status: "Delivered"
date: "2026-11-24"
adrs: "0200"
---

# Review Focus and Theater modes

## Objective

Let a reader remove the workbench chrome without changing the card, session, or
Dockview layout. Focus fills the app window with Review. Theater opens the same
Review surface in a centered floating window with a dark scrim, and its size and
dimming are profile preferences.

## Changes

- `panels/review/reviewPresentation.ts` defines the session-only
  `ReviewPresentation` state, the mode toggle, and the mode-aware Escape action.
- `panels/review/ReviewPresentationSurface.tsx` renders the Review section in
  normal, Focus, or Theater from one place, so the summary, empty, loading, and
  card states all follow the active mode. Theater uses the shared
  `FloatingWindow` with a new borderless frame, a drag grip, and the existing
  corner resize handle.
- `events.ts` adds the panel-targeted `review.presentationRequested` event; the
  Workbench command palette offers Focus, Theater, and Exit commands for the
  active Review pane.
- `ReviewPanel.tsx` adds the header Focus/Theater buttons, bare F/T shortcuts
  (with the typed-answer, menu, dialog, and rating-key guards), the mode
  subscription, the scrim, a mode-scoped Tab trap, and the Escape layering on top
  of ADR 0199.
- `shell/reviewTheaterPreferences.ts` stores backdrop transparency (default 30%)
  and maximum width (default 60%) profile-locally. Settings → Appearance gains a
  **Review theater** section with both ranges and a reset.
- `ReviewPanel.module.css`, `FloatingWindow.module.css`, `FloatingWindow.tsx`, and
  `tokens.css` add the scrim/surface styles, the borderless frame and grip, and
  z-index/scrim tokens below the command palette and floating dialogs.
- Settings → Keyboard shortcuts, Review help, Settings help, Keyboard shortcuts
  help, and the workbench architecture document describe the modes.

## Invariants

- Presentation is never written to the layout schema, panel config, backend, or
  scheduler. The Theater appearance preferences are profile-local and never
  reach a library.
- `ReviewPanel` is not remounted: the card, answer side, typed answer, timer,
  queue, and session state survive every toggle. Theater re-parents only the
  section's surface subtree.
- Theater is centered from the viewport, opens at the configured maximum width
  (60% by default) and 80% height, and clamps resizing to the configured maximum
  and 90% height.
- A 30% backdrop-transparency preference means a 70% opaque black scrim.
- Focus/Theater stay below the command palette and floating dialogs so overlays
  remain reachable.

## Verification

- `tests/reviewPresentation.test.ts` covers the toggle and Escape table.
- `tests/reviewTheaterPreferences.test.ts` covers defaults, clamping, saving,
  notification, reset, scrim alpha, and maximum-width fractions.
- `e2e/review-presentation.spec.ts` covers Focus geometry, the centered Theater
  window, the 70% scrim, moving, resizing, the Escape hierarchy, palette
  activation, and an unchanged saved layout.
- `e2e/review-theater-settings.spec.ts` covers the Appearance sliders, the live
  40%-width/90%-scrim result, and resetting the defaults.
- Workbench typecheck, Vitest, and build; the documentation gate.

## No schema or API change

No migration, API contract, or generated client change.
