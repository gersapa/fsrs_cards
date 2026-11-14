---
title: "0149 — Zoomable image viewer"
summary: "The shared floating image viewer gains fit-relative 1–8x zoom, clamped pan, Ctrl/Cmd+wheel and keyboard zoom, pointer pinch, a toolbar, and a Media Library entry point."
status: "Accepted"
date: "2026-11-14"
---

# 0149 — Zoomable image viewer

- **Status:** Accepted
- **Date:** 2026-11-14
- **Related:** ADR 0121 (media links in card fields), ADR 0127 (preview windows close on
  Escape), ADR 0129 (video and audio media), ADR 0146 (review summary and layered Escape).

## Context

Clicking a `media:` link in a card or editor opens the shared `MediaLinkViewer`, a floating
`FloatingWindow` containing `MediaEmbed`. The image is fitted to the window and cannot be
zoomed or panned, so a learner on a small window cannot inspect fine detail in a diagram or
scan. The Image Occlusion editor has its own private zoom/pan implementation, but the
general media viewer has none.

## Decision

- Add a shared `ZoomableImage` component and a pure `imageZoom` model. The image is laid out
  in a centered fit box (contain, never upscaled) and rendered with
  `translate(pan) scale(zoom)` around its center.
- **Fit on open; pan only when zoomed.** Zoom is fit-relative from 1 to 8; a fit view is
  always centered, and pan is clamped so an overflowing axis cannot leave the viewport.
- **Gestures:** Ctrl/Cmd+wheel zooms around the pointer (trackpad pinch arrives the same
  way); a plain wheel pans once zoomed; a two-pointer pinch zooms and tracks the midpoint;
  dragging pans when zoomed.
- **Keyboard and toolbar:** Ctrl/Cmd + `+`/`=`/`-`/`_`/`0` zoom/reset; double-click toggles
  fit and 2x at the pointer; a visible toolbar offers −, the percentage, +, and Reset/Fit.
- **Surfaces:** the shared viewer serves card/editor `media:` links. The Media Library
  image preview opens the same viewer when clicked. Inline card images stay non-clickable,
  hover previews stay non-interactive, and video/audio keep the ordinary player.
- **Escape stays with `FloatingWindow`.** The image viewer never handles, prevents, or
  stops Escape; the floating-window stack remains the single close authority (ADR 0127).
- No backend, schema, or media-serving change. The viewer continues to read the existing
  blob URL from `MediaProvider`.

## Consequences

- The `media-link-viewer` keeps its size/position/close behavior; only the image body gains
  zoom/pan. Small windows get a larger perceived image through zoom rather than a larger
  window.
- The Media Library details preview remains a preview; its click opens the floating viewer,
  so its panel-level Ctrl/Cmd +/−/0 thumbnail-size shortcuts and grid Ctrl+wheel are not
  repurposed.
- Inline card images and hover previews are unchanged; making inline images clickable is a
  separate change.
- Tests cover the pure fit/zoom/pan/pinch math, the toolbar, Ctrl/Cmd+wheel and keyboard
  zoom, drag panning, double-click reset, Escape close, and the Media Library entry point.
