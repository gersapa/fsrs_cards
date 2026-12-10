---
title: "0250 — Auto-render links that point at a picture"
summary: "Card text renders an https link that points straight at a remote picture as the picture, falling back to the link when the host refuses the load."
status: "Accepted"
date: "2026-12-09"
---

# 0250 — Auto-render links that point at a picture

- **Status:** Accepted
- **Date:** 2026-12-09
- **Amends:** ADR 0058 (Markdown and safe HTML for card fields).
- **Related:** ADR 0240 (SVG diagrams from clipboard HTML), ADR 0149 (inline card images
  are not clickable), ADR 0246 (back-image sizing).

## Context

A rendered answer copied from a chat page does not always carry its pictures as
`<img>` or `![alt](https://example.com/image.png)` Markdown. ChatGPT's copy path emits a
picture as a plain link to
its image CDN, for example
`[Gaucher cells](https://images.openai.com/static-rsc-4/…?purpose=inline)`. Pasting that
text stored a normal card link, so Review showed underlined link text where the answer
had shown the picture. The image URLs are public `https:` responses
(`Content-Type: image/jpeg`) served without cookies.

ADR 0058 already allows remote image sources; the missing piece is recognizing that a
link author intended a picture, without downloading or proxying anything.

## Decision

- **Render-time detection.** `CardMarkdown` treats a link as a picture when its `href`
  is an absolute `https:` URL and one of these holds:
  - the host is `images.openai.com` or an `*.oaiusercontent.com` host;
  - the path ends in `.png`, `.jpg`/`.jpeg`, `.gif`, `.webp`, `.avif`, `.bmp`, or `.svg`;
  - the query carries `purpose=inline`.
- **Picture first, link as fallback.** The link's visible text becomes the image `alt`.
  If the image fails to load (expired signature, hotlink refusal, offline), the component
  restores the original link with its normal click behavior, so the target is never lost.
- **Same image policy.** Only `https:` sources render; the image uses lazy loading, async
  decoding, and `referrerPolicy="no-referrer"`, matching the remote-image rule in ADR
  0058. Media links and `media:` images keep their existing paths.
- **Card surfaces only.** The behavior lives in `CardMarkdown`, so Review, the editor
  preview, templates, choice rows, Browse previews, and Quick Find share it. The assistant
  chat keeps its own renderer and is unchanged.
- **Paste bridge keeps links.** The clipboard HTML converter now preserves safe anchors as
  Markdown links so a rich paste does not drop the URL that this rule needs; unsafe anchor
  targets degrade to their text.
- **No backend, schema, API, OpenAPI, or generated-client change.** The picture is fetched
  by the webview from the link, never stored in the media library.

## Consequences

- A link to an image file now renders the image, even when the author wanted a link; the
  fallback only appears on a load error. Pages that merely end in an image extension (a
  rare case) show a broken-image area until the fallback link replaces it.
- Pictures whose host expires signatures or blocks hotlinking revert to links; copying the
  picture itself still uploads it to the media library.
- The detection list is deliberately small. Adding another image CDN is a one-line rule,
  not a new contract.
