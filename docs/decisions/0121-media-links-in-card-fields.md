---
title: "0121 — Media links in card fields and the floating image viewer"
summary: "Images in a field are inline alt references (ADR 0105, ADR 0116). That is right for a diagram the card tests, but wrong for an explanation: a large image…"
status: "Accepted"
date: "2026-11-11"
---

# 0121 — Media links in card fields and the floating image viewer

- **Status:** Accepted
- **Date:** 2026-11-11

## Context

Images in a field are inline `![alt](media:<uuid>)` references (ADR 0105, ADR 0116).
That is right for a diagram the card tests, but wrong for an explanation: a large image
pushes the answer down and is visible before the reader needs it. The editor already lets
a user select field text and insert an external Markdown link, and the Media Library lists
and previews every image, but there was no way to connect the two.

A media link must remain ordinary field text so it survives save, copy, export, and future
sync without a new column or API. The backend media-usage scan already counts any
`media:<uuid>` occurrence, so a linked image must protect the file from deletion exactly
like an inline image.

## Decision

### Grammar and storage

A media link is a Markdown link whose target is a canonical `media:<uuid>` reference:

```markdown
[the diagram](media:018f0000-0000-7000-8000-000000000001)
```

The selected text is normalized to one line (whitespace collapsed), Markdown link
characters are escaped, and it is capped at 300 characters. An empty selection falls back
to `image`. Nothing new is stored: the reference lives in the field's Markdown, is carried
verbatim by CSV and Library JSON export, and participates in media usage through the
existing `media_ids_in_text` grammar.

The client sanitizer accepts `media` for `href` only when `mediaIdFromUrl` recognizes the
full canonical UUID. Other schemes (`javascript:`, `data:`, `file:`) and malformed
`media:` values remain unsafe; a media link never navigates the workbench or loads a
remote page.

### Authoring

The Note Editor's insert group gains **Link selection to media**. It captures the current
field selection and opens a modal picker over `GET /v1/media` (`kind=image`, name search,
24 per page, thumbnails and usage). Choosing an image and pressing **Link** splices
`[text](media:<uuid>)` into the captured selection; a changed field appends instead, using
the same `applyTextInsertion` helper as image uploads. The picker is a focused view of the
library inside the editor, not the Media Library pane: switching panes would lose the
field selection and the editor's draft context. The Media Library remains available from
its toolbar button and activity bar.

The picker is images-only because audio and video are not supported yet. It does not
upload, delete, or change library rows.

### Reading

`CardMarkdown` resolves a `media:` link into a draggable, resizable `FloatingWindow`
containing the image, titled with the link text, and never treats it as an external link.
This applies to the live editor preview, the Preview window, Review, Browse hover and
preview surfaces, and any other card face that uses `CardMarkdown`. The viewer reads bytes
through `MediaProvider`; a missing image shows the existing fallback. Escape or the close
button dismisses it. The window is non-modal so the card stays readable while the image is
open.

## Consequences

- Existing notes are unaffected; no migration or schema change.
- Searching for `media:` still finds both inline images and links, and the Media Library
  reports both as usage.
- The picker duplicates a small amount of list UI instead of coupling the editor to the
  Media Library panel. A future shared picker can replace it without changing the stored
  grammar.
- Audio, video, and text targets are not links yet; extending the grammar later would use
  the same `media:` URL and viewer.
- The floating window's size is remembered per device under
  `fsrs-cards.media-link-viewer.size.v1`; its position is not persisted, matching the other
  floating windows.
