---
title: "0279 — Image viewer closes only through its button or Ctrl/Cmd+W"
summary: "The zoomed image viewer ignores presses outside its window and consumes Escape without closing; only its title-bar × button or Ctrl/Cmd+W closes it."
status: "Accepted"
date: "2026-12-22"
---

# 0279 — Image viewer closes only through its button or Ctrl/Cmd+W

- **Status:** Accepted
- **Date:** 2026-12-22
- **Related:** ADR 0149 (zoomable image viewer), ADR 0127 (preview windows close on
  Escape), ADR 0251 (zoom pictures rendered from card links in Review).

## Context

The zoomed image viewer in a Review card is a floating window over the Review surface.
It dismissed on a primary-button press outside its frame and on Escape. Clicking the
card around the image therefore closed the viewer by accident while the same click
passed through to whatever was behind the window. The learner wants to close the image
window deliberately, like a desktop image window: with the top-right × button or
Ctrl/Cmd+W.

## Decision

- **Outside presses are ignored.** The image-mode `MediaLinkViewer` no longer enables
  the floating window's outside-pointer dismissal; clicking outside leaves the viewer
  open.
- **Escape is consumed, not closed.** `FloatingWindow` gains an opt-in
  `swallowEscape` behavior for the topmost window: Escape is prevented and does not
  propagate, so Review's Escape hierarchy (cancel the answer, leave the Overview, exit a
  mode) does not react behind the open viewer.
- **Ctrl/Cmd+W and the × button remain.** Ctrl/Cmd+W uses the existing focused-window
  close chord, and the title-bar × button stays the pointer close control.
- The change applies only to the zoomed image viewer (image mode). Text media-link
  windows keep their existing Escape and close behavior. No backend, schema, API, or
  storage change.

## Consequences

- The zoomed image window cannot be dismissed by an accidental click on the card or by
  Escape; it closes only through its × button or Ctrl/Cmd+W while focused.
- ADR 0149's clause that Escape stays with `FloatingWindow` is narrowed for image-mode
  viewers only; other floating windows still close on Escape.
- Tests cover the ignored outside press and swallowed Escape, plus closing through the ×
  button and Ctrl/Cmd+W.
