---
title: "Auto-render links that point at a picture"
summary: "Card text now shows the picture behind an https image link, including the image-CDN links a copied chat answer produces, and restores the link if the picture cannot load."
status: "Delivered"
date: "2026-12-09"
adrs: "0250"
schema: ""
---

# Auto-render links that point at a picture

## Objective

Copied chat answers sometimes arrive as Markdown links to pictures rather than image
Markdown — for example
`[Gaucher cells](https://images.openai.com/static-rsc-4/…?purpose=inline)`. The field kept
the link, so Review showed underlined link text where the answer had shown the picture.
The card now renders the picture and falls back to the original link only when the host
refuses the load.

## Decisions

- **Recognize, do not download.** `isLikelyImageLink` in `cardMarkdownPolicy.ts` accepts
  an absolute `https:` link when the host is `images.openai.com`/`*.oaiusercontent.com`,
  the path ends in a known image extension, or the query carries `purpose=inline`. The
  webview fetches the picture; nothing is proxied or stored (ADR 0250).
- **Picture first.** `CardMarkdown`'s link component returns an `<img>` with the link's
  visible text as `alt`, lazy loading, async decoding, and no referrer. An `error` event
  swaps in the original anchor, so a dead or blocked URL still opens.
- **One renderer.** Review, the editor preview, templates, choice rows, Browse previews,
  and Quick Find all use `CardMarkdown`, so the behavior is uniform. The assistant chat is
  unchanged.
- **The paste bridge keeps links.** The clipboard HTML converter now turns safe anchors
  into Markdown links instead of dropping the target; unsafe anchors keep only their text.
  This lets a rich paste of a rendered answer work with the new rendering rule too.
- No backend, schema, API, OpenAPI, generated-client, or media-library change.

## Changes

- `cardMarkdownPolicy.ts`: `isLikelyImageLink` with the host/path/query rules.
- `CardMarkdown.tsx`: `AutoImageLink` renders the picture and restores the link after a
  load error.
- `pastedHtml.ts`: preserves safe anchor hrefs as angle-bracketed Markdown links.
- Tests cover host, extension and query detection; image rendering for a link; ordinary
  links staying links; unsafe anchors; and the paste anchor round-trip.

## Verification

- `pnpm --dir apps/workbench exec vitest run tests/pastedHtml.test.ts
  tests/cardMarkdown.test.ts tests/cardMarkdownPolicy.test.ts` passes.
- `pnpm workbench:typecheck`, `pnpm workbench:test`, and `pnpm workbench:build` pass.
- The copied `images.openai.com` URL from the reported card returns `200 image/jpeg` to a
  cookie-free request, so the desktop webview can load it.
- The documentation tests and `pnpm docs:check` pass.
