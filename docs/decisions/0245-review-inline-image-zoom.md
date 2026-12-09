---
title: "0245 — Review inline image zoom"
summary: "In Review and history peek, double-clicking an inline library image opens the shared zoom viewer at natural size, capped to 90% of the viewport; raw occlusion images stay excluded."
status: "Accepted"
date: "2026-12-08"
---

# 0245 — Review inline image zoom

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** ADR 0149 (zoomable image viewer; inline card images stay non-clickable).
- **Related:** ADR 0121 (media links in card fields), ADR 0127 (floating windows close on
  Escape), ADR 0129 (video and audio media), ADR 0133 (real-size floating preview),
  ADR 0146 (review summary and layered Escape).

## Context

Review card content is capped at roughly `80ch`, and every inline image is `max-width:
100%`. A detailed diagram or scan is downscaled to the card column, so a learner cannot
inspect fine detail. The shared `MediaLinkViewer` already provides a floating
`ZoomableImage` with fit, zoom, pan, pinch, and Escape, but ADR 0149 deliberately left
inline images non-clickable and limited the viewer to `media:` links and the Media Library
preview.

## Decision

- **Review and history peek only.** Double-clicking an inline library image (`![alt]
  (media:<uuid>)`, rendered by `MediaEmbed` with `data-media-kind="image"` and
  `data-media-id`) opens the shared viewer. The Note Editor preview, Browse and Quick
  Search previews, and the Media Library keep their current behavior.
- **Natural-size window.** The outer window is the image's intrinsic CSS-pixel size plus
  window chrome, capped at 90% of the owning viewport and floored at 320×240 by
  `FloatingWindow`. No size or position is remembered for this entry point; each open
  recomputes from that image. If the natural dimensions are unusable, the existing
  860×640 viewer default is used.
- **Fit on open.** The image starts fitted (whole image visible) using the existing
  fit-relative 100% model. Ctrl/Cmd+wheel, Ctrl/Cmd `+`/`-`/`0`, the toolbar, pinch, and
  drag-to-pan remain the zoom and inspection gestures. Zoom stays fit-relative 1–8×.
- **Panel-owned lifecycle.** Viewer state lives in `ReviewPanel`, keyed by the visible
  surface (live card or history entry). Revealing the answer and flipping a peek side keep
  it open; a card change, peek-entry change, end screen, or inactive pane closes it. A
  second image opened while one is showing remounts the window at the new natural size.
- **Delegation, not shared-renderer callbacks.** The Review card body and peek article
  resolve the clicked target to a library image. Images inside a `media:` link are ignored
  because the link already opens its own viewer; the pronunciation path explicitly ignores
  images.
- **Exclusions.** Raw image-occlusion images carry only `data-media-id` and never open,
  because the unmasked image would bypass masks and reveal answers. Header and back-extra
  Markdown images are ordinary content and do open. Remote HTTPS images, video, and audio
  do not open.
- **No backend, schema, API, OpenAPI, or generated-client change.**

## Consequences

- The `+18/+53` window-chrome constants are coupled to `FloatingWindow` and
  `MediaLinkViewer` CSS; the end-to-end window-size assertions are the drift guard.
- A double-click on an image inside a multiple-choice label may also activate the choice;
  the viewer opening is the intended result, and the selection side effect is accepted.
- There is no keyboard-only trigger, hover cue, tooltip, or focus restoration on close.
  The gesture is mouse-only, like the existing media-link viewer.
- Occlusion images remain inspectable only through the masked card. Opening the raw image
  is intentionally impossible from Review.
- Extending the same gesture to the editor/Browse/Quick Search previews or to remote
  images is separate work.
