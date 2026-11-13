---
title: "0133 — Real-size floating Note Editor Preview"
summary: "The Note Editor's Preview window was a modal portal capped at 60% of the workbench width and height. A fitPreviewScale layout pass measured the card and…"
status: "Accepted"
date: "2026-11-12"
---

# 0133 — Real-size floating Note Editor Preview

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** ADR 0127 (single-Escape close). The Preview now participates in the shared
  floating-window stack instead of the editor's `useEscapeToClose`/overlay path.

## Context

The Note Editor's Preview window was a modal portal capped at 60% of the workbench width
and height. A `fitPreviewScale` layout pass measured the card and applied a uniform CSS
scale so a long face always fit without scrollbars. The user wants the card at its real
review size instead, with the window itself providing the space: a floating, movable,
resizable window up to 80% of the app window, scrollbars when the card does not fit, and
the review bar and Close controls fixed while the card scrolls. The window should remember
its geometry per desktop profile so it can stay beside the editor on a large screen.

## Decision

### Window

- The Preview is a non-modal `FloatingWindow`, portaled to the owning window body.
- It opens at 80% of the owner's width and height on first use. It can be dragged by its
  title bar and resized from the corner, but never exceeds 80% of the current viewport.
- Position and size are saved on move/resize end and restored on the next open, clamped to
  the current viewport. They live in profile-scoped local UI storage under
  `fsrs-cards.note-editor.preview-window.geometry.v1` through `profileStorage()`, not in
  backend settings. A single profile key means the last move/resize wins across the main
  window and detached panes; viewport-relative coordinates are clamped rather than storing
  OS screen coordinates.
- The geometry math supports optional fractional maximums in
  `floatingWindowGeometry.maxFloatingSize`; the strict 80% cap wins over the minimum size on
  a tiny viewport. Other `FloatingWindow` users keep their device-level size-only behavior.
- The Preview keeps its docked/elevated stacking through an optional `layerZIndex` (91 in
  the docked editor, 170 in the elevated floating editor). The Help button moves into the
  header actions slot.

### Card and pinned controls

- The card renders at 100% (no transform/scale); text wraps to the window width. The card
  face sits in a dedicated scroll container when it is taller or wider than the window.
- Card tabs stay fixed at the top. The review bar (Show answer / four ratings) and the
  Close row stay fixed at the bottom; only the card face scrolls. The scroll position
  resets when switching cards, revealing the answer, or rating/resetting the preview.
- The review replica content (template segments, OcclusionCard, CardMarkdown, scoped
  template CSS, media embeds, tabs, reveal/rating behavior) is unchanged.

### Escape and focus

- The Preview joins the shared `FloatingWindow` Escape stack: one Escape closes the
  topmost floating window (for example a Media Link Viewer opened over the Preview), the
  next reaches the host. The Preview no longer calls `useEscapeToClose`, and `previewOpen`
  is removed from the editor's document-level overlay registration. It remains in
  `closeTopmostOverlay()` so the host window's × closes the Preview before the dirty-close
  confirmation.
- The editor's custom-overlay handler runs in the capture phase, ignores events from
  floating windows, and stops the event when it closes a Fields/Cards/picker dialog above
  the Preview. Focus returns to the Preview trigger on close.

## Consequences

- No schema, API, migration, export, or content change. Geometry is per-profile UI state
  and is not part of the library or backups.
- The old `previewScale.ts` fit ratio and its unit test are removed; the 60% CSS cap and
  scroll-blocking overflow chain are gone.
- E2E assertions tied to 60% and `data-scale` are replaced with 80% size, real-size/scroll,
  pinned-footer, drag/resize, geometry-restore, viewport-shrink, and detached-popup checks.
- A saved geometry from a larger monitor or another popout is clamped on restore; it is
  not guaranteed to reappear at the same OS screen coordinate.
- Plain text wraps; intrinsically wide template/media content may still need horizontal
  scrolling, so the scroll container uses `overflow: auto` rather than clipping.
