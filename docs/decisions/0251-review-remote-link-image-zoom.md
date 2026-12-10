---
title: "0251 — Zoom pictures rendered from card links in Review"
summary: "A remote picture that CardMarkdown renders from an https link is an inline zoom target in Review and its history peek, opening the shared viewer directly by URL."
status: "Accepted"
date: "2026-12-10"
---

# 0251 — Zoom pictures rendered from card links in Review

- **Status:** Accepted
- **Date:** 2026-12-10
- **Amends:** ADR 0245 (Review inline image zoom excluded remote HTTPS images), ADR 0250
  (link-rendered pictures).
- **Related:** ADR 0149 (zoomable image viewer), ADR 0246 (Review back-image sizing),
  ADR 0058 (Markdown and safe HTML for card fields).

## Context

ADR 0250 makes a card link that points straight at a remote picture render as the picture,
so a copied chat answer shows its illustrations. ADR 0245 deliberately limited inline zoom
targets to library images (`media:<uuid>`) and excluded remote HTTPS images. The result is
inconsistent: a learner can inspect an uploaded diagram in the floating zoom window but
not a remote picture that looks identical on the card.

The picture is already loaded inline from an absolute `https:` URL that passed
`isLikelyImageLink` and `isSafeImageUrl`. The viewer can load the same URL directly.

## Decision

- **Review and history peek only.** The picture rendered by `AutoImageLink` becomes an
  inline zoom target in the live Review card and the past-card peek. The Note Editor
  preview, Browse and Quick Search previews, templates, Quick Find, and the assistant chat
  keep their current behavior.
- **Component-generated marker.** `AutoImageLink` emits `data-link-image-src` on the
  rendered `<img>`. The attribute is produced by the React component after sanitization,
  never parsed from user HTML or added to the sanitizer allowlist. `inlineImageOpenRequest`
  recognizes it alongside the existing library attributes.
- **Same gestures as a library image.** Double-click on either card side opens the viewer.
  On the eligible back side (`zoomableImages`, never inline/choice content) the picture is
  wrapped in the shared zoom frame: `cursor: zoom-in`, hover/focus magnifier badge, and a
  single-click target. Front-side single clicks do nothing.
- **Direct URL, still `https:` only.** The viewer loads the sanitized URL without adding a
  media-store entry or usage accounting. `media/imageViewer.ts` re-checks that the source
  is an absolute `https:` URL with a hostname before opening, because the resolver reads
  the DOM.
- **One viewer, one lifecycle.** Remote pictures use the same `MediaLinkViewer` image mode
  as library images: measured Review surface sizing, fit on open, 1–8× zoom, Ctrl/Cmd+wheel
  and keyboard zoom, pinch, drag-to-pan, toolbar, presentation re-fit, O/T reachability,
  Escape/close, and auto-close on card or peek-entry change. The remount key distinguishes
  `library:<id>` from `remote:<src>`.
- **Exclusions unchanged.** Raw remote Markdown images (`![](https://…)`), images inside a
  link, raw image-occlusion images, video, and audio are not zoom targets. A remote picture
  rendered from a link uses raster sizing even when the file is an SVG; it does not get the
  library SVG column-fill.
- **No backend, schema, API, OpenAPI, generated-client, sanitizer, or CSP change.**

## Consequences

- A signed or hotlink-protected URL may load inline but fail in the viewer; the viewer
  shows its missing-image placeholder. The inline link fallback does not exist inside the
  viewer, because the viewer has no link element to restore.
- Long signed query strings are held in React state, the remount key, and the DOM marker.
  This is harmless but noisy.
- The shared zoom-frame extraction must keep using `MediaEmbed.module.css`: its SVG width
  selectors size library SVGs and are asserted by the media end-to-end tests.
