---
title: "0246 — Review back-image sizing and surface-sized viewer"
summary: "Back-side library SVGs fill the answer column and visible card height, show a hover zoom cue and click, and open the viewer at the current Review size."
status: "Accepted"
date: "2026-12-08"
---

# 0246 — Review back-image sizing and surface-sized viewer

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** ADR 0245 (Review inline image zoom), ADR 0149 (inline card images are not
  clickable).
- **Related:** ADR 0240 (SVG diagrams as media), ADR 0121 (media links in card fields),
  ADR 0133 (real-size floating preview), ADR 0146 (review summary and layered Escape).

## Context

ADR 0245 made double-clicking an inline library image open the shared zoom viewer at the
image's natural size. That solved detail inspection but left two gaps on the back of a
card:

- A library SVG diagram is still capped by the `80ch` answer column and its intrinsic
  dimensions, so it renders smaller than the space the card body actually has.
- Double-click is undiscoverable, and the floating viewer's size is unrelated to the
  Review window. In Focus or Theater the learner expects the viewer to use the same
  surface.

The inline renderer is `<img>` for both SVG and raster (ADR 0240), so sizing SVG
differently requires a MIME marker, not a different element.

## Decision

- **MIME metadata without a second request.** The media cache records the normalized MIME
  essence from the fetched blob's `Content-Type` (or the upload's MIME). `MediaEmbed`
  exposes it as `data-media-mime`; `image/svg+xml` is the only expanded type.
- **Back-only SVG sizing.** A block image on the revealed back is wrapped in a zoom frame.
  An SVG frame uses `width: min(100%, calc(var(--review-card-body-height, 70vh) *
  aspect-ratio))`, with the image capped by the same measured body height. The card body
  publishes `--review-card-body-height` through a `ResizeObserver`; it scrolls, so the
  image changes `scrollHeight`, not the measured `clientHeight`. Raster images keep their
  current natural/`max-width` behavior.
- **Standard hover/click affordance.** Back-side block images show `cursor: zoom-in` and a
  small magnifier badge on hover; the whole image is a single-click target. The click opens
  only when the image is on the back, inside the zoom frame, and not inside a link, so the
  cue and the action always agree. Double-click remains the fallback on both sides.
- **Exclusions.** Front-side images, inline/choice content, images inside a `media:` link
  (the link owns the click), raw image-occlusion images, remote HTTPS images, video, and
  audio are unchanged.
- **Surface-sized viewer.** In image mode the outer window is the measured Review surface:
  the docked section in Standard, the fixed pane in Focus, and the theater section in
  Theater. The explicit maximum is that surface, with `margin: 0` and the existing 320x240
  floor. When the surface cannot be measured, the natural-size + 90% fallback is kept.
- **Mode re-fit.** The viewer state carries the surface size and the presentation mode as a
  fit key. A Standard/Focus/Theater change re-measures before paint and remounts the
  viewer, resetting fit to 100%. Arbitrary pane or theater-window resizes do not re-fit.
- **O/T reachability.** The surface-sized viewer covers the Review header and takes focus,
  so the O/T handler treats a target inside the viewer's `data-review-owned="true"` overlay
  as Review-owned: it bypasses the interaction-root and `role="dialog"` target guards for
  that overlay only, while the `aria-modal` guard remains. Other Review shortcuts stay
  blocked.
- **Zoom unchanged.** The viewer keeps fit-relative 100% and the 1-8x range. A default
  200% zoom-in cap is deferred.
- **No backend, schema, API, OpenAPI, or generated-client change.**

## Consequences

- Because the viewer matches the full Review surface, it covers the Show answer button and
  the peek side toggle. The learner closes it (Escape) before revealing or flipping; the
  previous "viewer survives reveal" pointer flow is no longer reachable. The state contract
  still keeps the viewer open across those changes if they happen another way.
- The SVG fit depends on a measured CSS variable and an aspect-ratio signal; if either is
  missing, the image stays at its normal width rather than breaking.
- The viewer's match includes size, not position: the floating window is centered in the
  app window rather than aligned to the Review surface.
- A single click on a back image is consumed by the viewer and no longer reaches any card
  content beneath it.
