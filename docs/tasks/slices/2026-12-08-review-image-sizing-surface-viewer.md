---
title: "Review back-image sizing and surface-sized viewer"
summary: "Back-side library SVGs fill the answer column and visible card body, show a hover zoom cue and single-click target, and open the floating viewer at the current Standard/Focus/Theater Review size."
status: "Delivered"
date: "2026-12-08"
adrs: "0246"
schema: ""
---

# Review back-image sizing and surface-sized viewer

## Objective

Make a back-side SVG diagram use the space the card body actually has, make the zoom
affordance discoverable with the standard hover cue, and size the floating viewer to the
current Review window in Standard, Focus, and Theater. The 200% default zoom cap was
deferred.

## Decisions

- Library SVGs only for expansion. Raster images keep their natural/`max-width` behavior.
- SVG width is `min(100%, body-height × aspect-ratio)` inside the `80ch` column; the
  card body publishes its visible height as `--review-card-body-height`.
- Back-side block images get `cursor: zoom-in`, a magnifier badge on hover, and a
  single-click target. Double-click remains the fallback on both sides.
- Front images, inline/choice content, linked images, raw occlusion images, remote HTTPS
  images, video, and audio stay excluded.
- The viewer matches the measured Review surface exactly (320x240 floor), with `margin: 0`
  and a natural-size fallback when unmeasured. It remounts and resets to fit when the
  presentation mode changes.
- O/T stay reachable while the viewer is open through `data-review-owned`; other Review
  shortcuts remain blocked.

## Implementation

- `media/mediaMime.ts` normalizes MIME essences; `MediaContext` keeps a MIME map beside
  kinds; `useMediaAsset` exposes `mimeType`.
- `MediaEmbed` adds an opt-in zoom frame with the badge, `data-media-mime`, and the
  aspect-ratio signal. A link context suppresses the frame inside `a` elements.
- `CardMarkdown` and `TemplateSegments` thread `zoomableImages`; only Review's back
  branches and the back of `ReviewPeekCard` enable it, and `inline` runs are excluded.
- `useCardBodyHeightVar` measures the live and peek card bodies with a `ResizeObserver`.
- `imageViewer.ts` adds `reviewSurfaceImageViewerSize`, `insideBackSide`/`zoomable`
  descriptor fields, and the back/zoomable requirements for the click helper.
- `FloatingWindow` exposes `margin` and `reviewOwned`; `MediaLinkViewer` accepts
  `surfaceSize`/`reviewOwned` and passes the double-click suppression window.
- `ReviewPanel` owns the click delegation, surface measurement, mode re-fit, and O/T
  bridge; `ReviewPeekCard` exposes `onClick` and measures its own body.
- Unit tests cover MIME normalization, surface sizing, and the descriptor factory;
  Playwright covers SVG fit, raster non-regression, hover/single-click, front fallback,
  linked exclusion, the surface size, and the mode re-fit.

## Verification

- `pnpm --filter @fsrs-cards/workbench typecheck`
- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/mediaMime.test.ts tests/imageViewer.test.ts tests/imageZoom.test.ts`
- `pnpm workbench:e2e e2e/media.spec.ts e2e/image-occlusion.spec.ts`
- `pnpm workbench:e2e e2e/review-presentation.spec.ts e2e/review-theater-settings.spec.ts e2e/markdown-field-links.spec.ts`
- `pnpm ci:frontend`
- `pnpm docs:generate`, `pnpm docs:check`, and the documentation pytest gate.

No API, schema, OpenAPI, or generated-client change.
