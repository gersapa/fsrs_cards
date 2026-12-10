---
title: "Remote images from clipboard HTML"
summary: "Pasting a copied answer that contains remote pictures keeps them as Markdown image links, so Review renders them instead of losing them on the plain-text fallback."
status: "Delivered"
date: "2026-12-09"
adrs: "—"
schema: ""
---

# Remote images from clipboard HTML

## Objective

Copying a rendered answer from a chat page and pasting it into a field kept the text but
dropped its pictures. The paste bridge only recognized inline `<svg>` and `data:` images
(ADR 0240); an ordinary `<img src="https://…">` made the HTML fall through to the
plain-text clipboard, which has blank lines where the pictures were. The pictures now
survive as normal card Markdown and render during repetition.

## Decisions

- **Link, not download.** A remote `https:` image becomes `![alt](https://example.com/image.png)` in the
  field. Field rendering already allows safe remote images (ADR 0058), so no media
  upload, schema, API, or backend fetch is involved. Inline SVG and `data:` images keep
  the existing upload path (ADR 0240).
- **HTTPS only.** The card URL policy is reused: `http:`, `data:`, `blob:`, relative
  paths, and `media:` references are ignored, so a copied fragment cannot inject a
  source the renderer would reject.
- **Keep the text and the order.** `pastedHtml.ts` converts the fragment to Markdown
  without a DOM: block elements become blank lines, list items keep a dash, entities
  decode, and each `<img>` is replaced in place by its image reference. Script, style,
  and head content never reaches the field. Only fragments with at least one remote
  image take this path; anything else still uses the ordinary plain-text paste.
- **Small images are skipped.** An `<img>` with explicit `width` and `height` both under
  32 px is treated as an icon or avatar, matching the diagram bridge's icon filter.
- **Destinations use angle brackets.** Signed query strings often carry commas and
  parentheses; `![alt](https://example.com/image.png)` keeps them intact in CommonMark.
- The note editor and Fast Add share the same bridge; the paste suppresses the plain
  text only when a Markdown conversion was produced.

## Changes

- Added `media/pastedHtml.ts` with `isRemoteImageUrl` and `pastedHtmlToMarkdown`.
- `NoteEditor.handleFieldPasteHtml` calls the converter after the diagram bridge and
  inserts the Markdown at the captured selection.
- `FastAddDialog` calls the same converter and inserts the Markdown with its existing
  `applyTextInsertion` path.
- Tests cover ordering, entity decoding, alt escaping, icon and scheme filtering, the
  lazy `data-src`/`srcset` fallbacks, protocol-relative sources, script/style stripping,
  and the no-image fallback; a CardMarkdown test covers the angle-bracketed destination.

## Verification

- `pnpm --dir apps/workbench exec vitest run tests/pastedHtml.test.ts
  tests/cardMarkdown.test.ts tests/pastedDiagram.test.ts` passes (56 tests).
- `playwright test e2e/paste-diagram.spec.ts` passes: a remote `https:` picture pasted
  with its text becomes `![alt](https://example.com/image.png)` in the field and keeps
  no `<img>` markup.
- The full workbench suite (183 files, 1594 tests) and the Vite build pass.
- `pnpm workbench:typecheck` passes as the frontend gate.
- The documentation tests and `pnpm docs:check` pass.

## Limits

The field stores the remote URL, so a picture whose host expires the link or blocks
hotlinking may later show the fallback text. A runtime host that cannot reach the
internet shows the same fallback; copying the picture itself as a file still uploads it
to the media library.
