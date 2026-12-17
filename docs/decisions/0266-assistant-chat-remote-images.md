---
title: "0266 — Assistant chat renders remote Markdown images"
summary: "Assistant replies render https Markdown images inline as lazy no-referrer pictures linking to the full image; the prompt lets the model embed verified direct image URLs and forbids inventing them."
status: "Accepted"
date: "2026-12-16"
---

# 0266 — Assistant chat renders remote Markdown images

- **Status:** Accepted
- **Date:** 2026-12-16
- **Related:** ADR 0041 (DeepSeek web search), ADR 0044 (assistant web search across
  providers), ADR 0263 (DeepSeek Flash only with DeepSeek web tools)

## Context

ADR 0041 recorded that the assistant could not display remote images: the provider
returns text, and the desktop CSP restricted `img-src` to local, `data:`, and `blob:`
sources. The desktop CSP now allows `https:` images, and the assistant Markdown renderer
already styles `img` elements, but the model was never told that replies render images,
so it answered image requests with "I can't display images" and page links only.

Provider text web search returns pages and snippets, not guaranteed direct image files;
DeepSeek's image search only applies when the user message itself contains an image.

## Decision

1. Assistant Markdown renders standard Markdown image syntax inline (alt text in
   brackets, target in parentheses) when the URL is an absolute `https:` URL with a host.
   Each picture is lazy-loaded, uses
   `referrerPolicy="no-referrer"`, and is wrapped in a link that opens the full image in
   a new tab.
2. A non-https or empty image source renders its alt text as a fallback marker; if an
   image fails to load, its alt text becomes a link to the URL so the target is not lost.
3. The base system prompt tells the model that replies render GFM Markdown including
   remote images, that it may embed a direct `https` image URL present in search results
   or supplied by the learner, that it must never say it cannot display images, and that
   it must not invent or guess image URLs. When no direct image URL is available it says
   so and gives source page links.

## Consequences

- Replies can show pictures inline for any provider when a verified direct https image
  URL is available; image-only search results without direct URLs still appear as page
  links.
- Viewing an inline image makes the webview request that remote URL directly with no
  referrer; the provider and the image host see the request.
- No backend, schema, API-contract, or CSP change is involved; raw HTML stays disabled.
