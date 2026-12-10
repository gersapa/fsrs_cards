---
title: "Review zoom for pictures rendered from links"
summary: "Remote pictures that card links render as images now open the shared floating zoom viewer from Review and its history peek, with the same gestures and sizing as library images."
status: "Delivered"
date: "2026-12-10"
adrs: "0251"
schema: ""
---

# Review zoom for pictures rendered from links

## Objective

ADR 0250 made an https card link that points at a remote picture render as the picture.
Those pictures had no click behavior, because Review's delegated zoom resolver only
matched library images. A learner could see the picture but not inspect it in the floating
zoom window. This slice makes link-rendered pictures behave like inline library images in
Review and its history peek.

## Decisions

- `AutoImageLink` emits `data-link-image-src` on its rendered `<img>` and, when the Review
  back side is zoom-enabled (`zoomableImages`, never inline), wraps it in the shared
  `MediaZoomFrame` with the zoom-in cursor and hover badge.
- `inlineImageOpenRequest` (renamed from `libraryImageOpenRequest`) matches either
  `img[data-media-kind="image"][data-media-id]` or `img[data-link-image-src]` and returns a
  discriminated request: `{kind: "library", mediaId}` or `{kind: "remote", src}`.
- `MediaLinkViewer` accepts a direct `src` and renders the same `ZoomableImage` without the
  media store. The library and remote bodies are separate components so the media-store
  hook is never called for a remote URL.
- The remote source is re-checked as an absolute `https:` URL in `media/imageViewer.ts`;
  the sanitizer schema is unchanged because the marker is component-generated.
- Gestures, surface sizing, fit-on-open, presentation re-fit, O/T reachability, Escape, and
  auto-close all come from the existing viewer and Review lifecycle.
- No backend, schema, API, OpenAPI, or generated-client change.

## Changes

- `media/imageViewer.ts`: remote descriptor/request branch, `INLINE_IMAGE_SELECTOR`,
  `imageViewerRequestKey`, and the defensive `https:` check.
- `media/MediaEmbed.tsx`: extracted the shared `MediaZoomFrame`.
- `noteTypes/CardMarkdown.tsx`: `AutoImageLink` marker and frame.
- `media/MediaLinkViewer.tsx`: direct-URL branch and shared window sizing.
- `media/ZoomableImage.tsx`: optional `mediaId`.
- `panels/review/ReviewPanel.tsx`: renamed resolver, source spread, and remount key.

## Verification

- `pnpm --dir apps/workbench exec vitest run tests/imageViewer.test.ts
  tests/cardMarkdown.test.ts` passes.
- `pnpm workbench:typecheck` and `pnpm workbench:test` pass.
- `pnpm --dir apps/workbench exec playwright test e2e/media.spec.ts -g "remote
  link-rendered picture"` passes: the front picture opens on double-click with the Review
  surface size, and the back picture shows the frame/badge and opens on one click.
- The documentation tests and `pnpm docs:check` pass.
