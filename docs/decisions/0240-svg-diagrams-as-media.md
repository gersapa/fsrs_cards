---
title: "0240 — SVG diagrams are media, never inline field markup"
summary: "Pasted diagrams are captured from clipboard HTML, normalized, and stored as image/svg+xml media rendered through <img>, with scripts and external resources disabled."
status: "Accepted"
date: "2026-12-08"
---

# 0240 — SVG diagrams are media, never inline field markup

- **Status:** Accepted
- **Date:** 2026-12-08
- **Related:** ADR 0058 (Markdown and a safe HTML subset), ADR 0105 (image media
  library), ADR 0107 (Fast Add image paste/drop), ADR 0129 (video and audio media)

## Context

Card fields are Markdown plus a closed safe-HTML subset. Paste reads file items and
`text/plain` only, so a diagram copied from a rendered explanation (ChatGPT and similar)
arrives as an inline `<svg>` in `text/html` and is lost; the plain-text fallback leaves
only its labels.

Allowing `<svg>` inline would mean allowing `<style>`, `style=` attributes, and SVG
attributes. A `<style>` element inside inline SVG is not scoped and applies to the whole
workbench document, and SVG also carries script, event-handler, and external-reference
surfaces. That would undo ADR 0058 and put every card render at risk. The media library
already provides deduplication, usage tracking, recycle-bin behavior, export, backup, and
authenticated serving for images, so the image path is the natural home for a diagram.

## Decision

- **SVG is an image media type, not field markup.** Add `image/svg+xml` to the canonical
  media types. A field references a pasted diagram with the normal
  `![alt](media:<uuid>)` Markdown image.
- **SVG renders only through `<img>`.** The workbench fetches the media blob and renders
  it as an image; it never injects the markup into the application DOM. Browser
  SVG-as-image mode disables scripts and external loads and isolates the SVG's CSS.
- **Paste captures diagrams.** The editor and Fast Add read `text/html` in addition to
  files and plain text. A new DOM-free bridge finds inline `<svg>` blocks and `data:`
  images, strips scripts, event-handler attributes, and `javascript:` URLs, and
  normalizes the root so the file has explicit `width`/`height` (from attributes or
  `viewBox`), a `viewBox` when only a size was present, and a white background rect for
  legibility in either theme. The resulting `File` uploads through the existing
  `POST /v1/media` path and inserts the reference at the captured selection.
- **The server validates and bounds the file.** `probe_media` accepts an SVG whose first
  element is `<svg>`, reads dimensions from `width`/`height`/`viewBox`, rejects files
  without a usable size, applies the 10 MB image cap and the 50-megapixel cap, and
  rejects `<script>` or `javascript:` content. Files larger than the cap are rejected by
  size before any full decode.
- **Serving is defensive.** The content endpoint adds
  `Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline';
  font-src data:; script-src 'none'; object-src 'none'; frame-ancestors 'none';
  form-action 'none'; base-uri 'none'` to SVG responses, next to the existing `nosniff`.
  The policy also covers a direct navigation or a downloaded copy.
- **The companion media schema moves 6 → 7.** The `media_files` MIME check gains
  `image/svg+xml`. Versions 2–6 rebuild the SQLite table in place; hosted PostgreSQL
  drops and re-adds the check. There is no main-database Alembic migration.

## Consequences

- Diagrams copied from a rendered explanation survive as crisp vector images with clean
  field text, and they participate in the Media Library, deduplication, backups, and
  export.
- The safe-HTML contract is unchanged: raw `<svg>` in a field is still stripped by the
  sanitizer, so imported note text cannot inject one.
- SVG CSS and fonts are isolated inside the image; externally referenced fonts do not
  load, and a diagram that depends on the surrounding page for layout may render at its
  intrinsic size instead.
- The paste bridge normalizes a white background. A diagram authored for a dark
  background keeps its own fills; only fully transparent light-text output needs a
  different image.
- Not captured: diagrams that exist only as a live canvas or widget with no serialized
  SVG. Copying such a diagram as an image file already works through the existing file
  paste path.
