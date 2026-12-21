---
title: "0200 — Review Focus and Theater presentation modes"
summary: "Focus fills the window with Review; Theater opens it in a centered, movable, resizable borderless window over a configurable scrim. Session-only; F/T toggle and Escape backs out one step."
status: "Accepted"
date: "2026-11-24"
---

# 0200 — Review Focus and Theater presentation modes

- **Status:** Accepted
- **Date:** 2026-11-24
- **Related:** ADR 0199 (Escape on the question side returns to the summary),
  ADR 0038 (detached panes and no tabs).

## Context

The Review pane shares the app window with the shell header, activity bar,
sidebars, and status bar. On a wide monitor the card competes with that chrome,
and the pane can be much wider than a comfortable reading measure. The owner
asked for two reversible presentation modes rather than another layout:

- **Focus** fills the app window with Review and removes the outer distraction.
  The Review pane's own header (Pause, End, Skip, Scope, Stats, Help) stays.
- **Theater** opens Review in a borderless floating window: centered, movable,
  resizable, and proportioned from the screen rather than the pane. A dark scrim
  behind it keeps the rest of the workbench out of the way.

Both modes must be free: entering or leaving them cannot change the card, answer
side, typed text, timer, queue, session, scroll position, or the saved Dockview
layout.

## Decision

- **Presentation is session-only component state.** `ReviewPresentation` is
  `"normal" | "focus" | "theater"` and is never stored in the layout schema, a
  panel config, profile storage, the backend, or the scheduler. A reload returns
  to the normal layout.
- **Focus makes the mounted panel fixed.** The existing Review `<section>` gets
  `position: fixed; inset: 0` and a z-index above the shell. The panel is not
  reparented or remounted, so the card, answer side, typed answer, timer, and
  queue survive.
- **Theater reuses the in-app floating-window shell.** The same Review section is
  rendered inside a borderless `FloatingWindow` with a slim drag grip, a close
  control, and the existing corner resize handle. It opens centered at the
  configured maximum width (default 60% of the viewport) and 80% of the viewport
  height, capped at 90% height. It is movable and resizable inside the viewport;
  a manual size/position lasts for that open window. The saved dock layout is
  never touched.
- **Theater appearance is a profile preference.** Settings → Appearance →
  **Review theater** exposes **Backdrop transparency** (0–100%, default 30%) and
  **Maximum width** (30–95% of the screen, default 60%). Values live under
  `fsrs-cards.review.theater.v1` through the profile storage seam; a 30%
  transparency means a 70% opaque black scrim. The open window follows a
  settings change immediately, and the width limit also clamps a manual resize.
- **Activation and exit:** the Review header carries **Focus** and **Theater**
  buttons; bare **F** and **T** toggle them while Review is the active pane and
  focus is not in a text field, menu, modal, or another pane; and the command
  palette offers **Review: Focus mode**, **Review: Theater mode**, and
  **Review: Exit focus/theater**. The same button or key exits. A key configured
  as a rating key keeps that meaning on the answer side, as with **E**.
- **Escape backs out one step.** Inside a mode the ADR 0199 hierarchy is
  unchanged: the answer side returns to the question side, and the question side
  returns to the summary. Escape on that summary leaves the mode. Overlays and
  the graded pause keep Escape first. **F**/**T** exit immediately from any
  state. The Theater window itself does not consume Escape (its
  `closeOnEscape` is off); the Review hierarchy owns it.
- **Scope and accessibility:** the mode is bound to the active Review pane and
  resets when another pane becomes active. While a mode is active, Tab is
  trapped inside the Review surface — including the Theater window's close
  control — so covered shell chrome cannot take focus. Portaled dialogs and the
  command palette keep their own focus handling.
- **Stacking:** the scrim sits above the shell (z-index 90), the Theater window
  above the scrim (95), and the command palette (100) and floating dialogs (160)
  above both. This relies on Dockview's normal group chain not creating a
  stacking context, which is true for the pinned Dockview version.
- **No backend, schema, API, scheduler, or layout-version change.**
- Superseded clause (ADR 0239): the active-pane reset becomes suspend-and-restore. The
  mode is remembered per Review pane for the session, an inactive pane renders normally,
  and returning to the pane — including after the Notes editor or another child pane
  replaced it — restores Focus or Theater.
- Superseded clauses (ADR 0275): Escape no longer exits Focus or Theater before the
  Overview summary. The summary takes over the same surface and mode, and Study Now or
  Open review resumes Review in it; Escape on the summary itself exits the mode.

## Consequences

- Focus and Theater are instant toggles. ReviewPanel stays mounted; only the
  section's surface subtree is re-parented in Theater, so the card, answer side,
  typed answer, timer, queue, and session state in ReviewPanel survive.
- Theater does not remember a manual size or position after it closes; each open
  starts centered at the configured proportions. This keeps the 60% screen-based
  default predictable.
- The mode is local to the pane and the session; it is not restored on reload or
  shared with another window.
- `tests/reviewPresentation.test.ts` covers the mode toggle and Escape decision;
  `tests/reviewTheaterPreferences.test.ts` covers the preference ranges and
  scrim alpha; `e2e/review-presentation.spec.ts` covers Focus geometry, the
  centered Theater window, the scrim, move/resize, Escape layering, palette
  activation, and an unchanged saved layout;
  `e2e/review-theater-settings.spec.ts` covers the Settings sliders and reset.
