---
title: "Review inline image zoom"
summary: "Double-clicking an inline library image in Review or history peek opens the shared zoom viewer at natural size, capped to 90% of the app window; raw occlusion images stay masked."
status: "Delivered"
date: "2026-12-08"
adrs: "0245"
schema: ""
---

# Review inline image zoom

## Objective

Let a learner inspect an inline card image at full detail during repetition, where the
card column's `80ch` measure and `max-width: 100%` otherwise downscale it. The gesture is a
double-click on the image; the result is the existing floating zoom viewer at the image's
natural size.

## Decisions

- Scope is the Review live card and history peek only. The Note Editor, Browse, Quick
  Search, and Media Library keep their current behavior.
- Library `media:` images only. Remote HTTPS images, video, audio, and raw image-occlusion
  images do not open. Raw occlusion images would bypass masks and reveal answers.
- The window opens at the image's natural CSS-pixel size plus window chrome, capped at 90%
  of the viewport and floored at 320×240 by `FloatingWindow`, with no remembered geometry.
- The image is fit on open and the existing fit-relative 1–8× zoom, pan, pinch, keyboard,
  toolbar, and Escape behavior is unchanged.
- Viewer state is owned by `ReviewPanel` and keyed by the visible surface, so it survives
  answer reveal and peek side flips and closes when the card, peek entry, or pane changes.

## Implementation

- `media/imageViewer.ts` provides the pure descriptor-to-request mapping, natural-size
  window math, and the DOM delegation helper.
- `MediaLinkViewer` gains image mode: natural-size preferred dimensions, the 90% cap/no
  remembered size, and image-specific labels/test id. Link and media-player behavior is
  unchanged.
- `ReviewPanel` delegates double-clicks on the live card body and passes the handler to
  `ReviewPeekCard`; `ReviewPeekCard` exposes an optional `onDoubleClick` on its article.
- `pronunciationSelection` ignores images so Ctrl/Cmd+double-click cannot resolve a nearby
  word.
- Unit tests cover the sizing and descriptor rules; Playwright covers natural size,
  reveal survival, the cap, peek floor/side flip, and the occlusion exclusion.

## Verification

- `pnpm --filter @fsrs-cards/workbench typecheck`
- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/imageViewer.test.ts`
- `pnpm workbench:e2e e2e/media.spec.ts`
- `pnpm workbench:e2e e2e/image-occlusion.spec.ts`
- `pnpm ci:frontend`
- `pnpm docs:generate`, `pnpm docs:check`, and the documentation pytest gate.

No API, schema, OpenAPI, or generated-client change.
