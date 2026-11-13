---
title: "0112 — Image Occlusion editor parity with Anki 26.09.4"
summary: "ADR 0108 introduced the built-in Image Occlusion note type and ADR 0111 added the mask-editor toggle and reset. The editor still used our own layout, tool set,…"
status: "Accepted"
date: "2026-11-10"
---

# 0112 — Image Occlusion editor parity with Anki 26.09.4

- **Status:** Accepted
- **Date:** 2026-11-10
- **Amends:** ADR 0108, ADR 0111
- **Related:** ADR 0035, ADR 0106

## Context

ADR 0108 introduced the built-in Image Occlusion note type and ADR 0111 added the
mask-editor toggle and reset. The editor still used our own layout, tool set, options row,
and mask styling. The user asked for the mask editor to be a carbon copy of desktop Anki
26.09.4 (their installed version), keeping the surrounding note editor as ours. The
reference was the Anki source at tag `26.09.4`; the linked AnkiDroid repository is the
Android port and does not match the screenshots.

Decisions confirmed with the user:

- copy the IO editor only, not Anki's whole note window;
- exactly six tools and Anki's toolbar order;
- per-mask fill (the Fill tool colors the clicked mask or its grouped set);
- keep Hide All/Reveal All as a third mode even though Anki 26.09.4 offers two;
- use a modern color picker instead of a pixel copy of Qt's Select Color dialog;
- Anki's eye toggle instead of our opacity slider;
- Anki-style white Arial text objects;
- remove the grid, snap, mask-visibility control, and Freehand/Arrow tools.

## Decision

- The left rail is full height and holds Select (S), Rectangle (R), Ellipse (E), Polygon
  (P), Text (T), and Fill (C) with Material Design icons. The mask toolbar above the canvas
  follows Anki's order: mode dropdown, undo/redo, zoom out/in/reset, eye/translucency,
  delete/duplicate, group/ungroup/select all, and the six-item alignment dropdown.
- Masks default to Anki's `#ffeba2` fill with a `#212121` 1 px non-scaling border. The eye
  stores document opacity `1` or `0.4`; existing stored values render unchanged until the
  first toggle. Each shape may carry its own `fill`; Fill applies it to the clicked mask or
  every mask in its group, and new masks still start `#ffeba2`.
- The Fill tool opens a modern popover with the native browser color input, a 12×4 basic
  palette, a persisted custom palette (localStorage), a hex field, and the EyeDropper
  screen picker when supported. This is a deliberate deviation from Qt's Select Color
  window.
- Text creates Anki's white text object with black Arial text, initial "text" selected,
  and stores its font size as a fraction of the image height so it scales in the editor
  and in cards. Editing is multiline: Enter inserts a line, Ctrl/Cmd+Enter or blur
  commits, and Escape cancels. Text stays an annotation and never creates a card.
- Zoom is continuous 0.5–5 in ×1.1 steps; `[`/`]`/`F` work, Ctrl/Cmd+wheel zooms around the
  pointer, and the wheel/Space/middle-drag pans. Pinch zoom is not implemented.
- Grouped masks select as one unit for move/resize/rotate/delete/duplicate/fill; alignment
  follows Anki's single-object vs multi-selection rules. Freehand and Arrow remain valid
  document shapes for older notes but are no longer tools.
- The note toolbar keeps our ordinary formatting toolbar and shows Anki's
  `mdiViewDashboard` / `mdiTableRefresh` buttons for Toggle Mask Editor and Reset, in the
  blue active state, with ADR 0111's behavior unchanged.
- The occlusion document gains optional per-shape `fill` (hex) and `font_size` (fraction of
  image height); both are validated by the backend and carried through the content payload
  and generated client.

## Consequences

- The editor's visible controls, defaults, shortcuts, and selection behavior now match the
  reference implementation closely. The deliberate deviations are the third mode, the
  modern color picker, and the absence of pinch zoom.
- The occlusion JSON contract is additive: notes without `fill`/`font_size` render with the
  document defaults, so existing libraries remain valid.
- The mask editor remains our SVG/DOM implementation rather than adopting Fabric.js; the
  user-visible geometry and gestures match, but internal selection details may differ at
  the pixel level.
