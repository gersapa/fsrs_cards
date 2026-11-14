---
title: "0058 — Markdown and a safe HTML subset for card fields"
summary: "Anki stores every field as HTML: the normal editor is rich text, each field has an HTML source toggle, templates and per-note-type CSS are HTML, and media…"
status: "Accepted"
date: "2026-11-04"
---

# 0058 — Markdown and a safe HTML subset for card fields

- **Status:** Accepted
- **Date:** 2026-11-04
- **Amends:** ADR 0029 and ADR 0035, which kept fields plain text. The note/card model,
  preview layout, and toolbar placement they define remain unchanged.
- **Amended by:** ADR 0126, which adds a source-preserving editor with live-preview
  links. Fields remain raw Markdown; full WYSIWYG remains deferred.
- **Vocabulary:** follows ADR 0031.

## Context

Anki stores every field as HTML: the normal editor is rich text, each field has an HTML
source toggle, templates and per-note-type CSS are HTML, and media lives in a media folder.
That gives the widest styling surface, but it also makes storage, CSV/JSON interchange,
sanitising and the editor substantially heavier.

`fsrs_cards` stores fields as raw text. ADR 0029 and ADR 0035 deliberately rejected HTML
storage and recommended a Markdown subset as the follow-up. The requirement is formatting
that is easy to author, round-trips through CSV/JSON unchanged, and still supports the few
styling controls GFM lacks (underline, highlight/colour, alignment).

## Decision

### Rendering

- Fields remain raw text. There is no schema, API, migration, OpenAPI or export change.
- A new `CardMarkdown` component renders card text with `react-markdown` + `remark-gfm` +
  `remark-breaks`, then `rehype-raw` + `rehype-sanitize`. The sanitized result is React
  elements, never an HTML string; `dangerouslySetInnerHTML` is not used.
- Markdown is interpreted everywhere a card face is shown: `TemplateSegments` (preview,
  review Multiple Choice, Preview window, template editor) and the non-Multiple-Choice
  review question/answer.
- The assistant keeps `AssistantMarkdown` with raw HTML disabled. Only card text receives
  the sanitized raw-HTML pass.

### Safe HTML subset

The sanitizer allows the GFM/CommonMark elements plus `u`, `mark`, `sub`, `sup`, `span`,
`div`, and `img`. It strips scripts, frames, forms, SVG, `style`, `id`, event handlers, and
arbitrary classes. Imported or shared content is therefore safe even though the library
stores its text verbatim.

Styling uses a closed class vocabulary instead of `style` attributes:

| Purpose | Class |
|---|---|
| Text colour | `c-red`, `c-green`, `c-blue`, `c-amber`, `c-muted` |
| Highlight | `hl-yellow`, `hl-green`, `hl-blue`, `hl-red` |
| Alignment | `align-left`, `align-center`, `align-right`, `align-justify` |

Classes map to theme tokens, so light/dark themes stay readable. Arbitrary CSS is rejected
because it can position or hide workbench chrome and load remote resources outside the URL
policy. Links open through `src/platform` `openExternal`; images must be absolute `https:`
URLs and render with lazy loading and no referrer.

### Segments and editing

- Consecutive text segments render as one Markdown run; a `{{choices}}` or
  `{{correct_answers}}` marker is a boundary. The answer marker keeps its own inline element
  and `data-testid`.
- Choice text renders inline Markdown without introducing block wrappers.
- The note-editor toolbar becomes active: bold, italic, strikethrough, underline, highlight,
  colour, alignment, bullet/numbered lists, link and image insert Markdown or the allowed
  tags. Font size, math, abbreviation and raw HTML-source actions remain unavailable.
- Typed-answer comparison strips Markdown and the safe tags from the expected back, so
  `**Paris**` matches a typed `Paris`.

### Import/export and storage

CSV and Library JSON continue to carry raw field text, including Markdown punctuation and
safe HTML tags; sanitising happens only at render. The obsolete disabled "Allow HTML in
fields" import control is removed. The Tauri CSP adds `https:` to `img-src` so image-by-URL
cards work in the desktop shell; remote images may fail offline.

## Consequences

- Existing notes containing `*`, `_`, `#`, list markers, four-space indentation or
  angle-bracket text may render differently. Escaping (`\*`, `&lt;`) is documented; stored
  text is not migrated.
- No schema or API change and no export format change. The content hash covers the raw text.
- New workbench dependencies: `remark-breaks`, `rehype-raw`, `rehype-sanitize`.
- Full HTML storage, a full WYSIWYG editor, local media and arbitrary colours remain
  follow-ups. ADR 0126 implements a source-preserving field editor that live-previews
  inline links while keeping raw Markdown storage. A per-field "plain text" switch (a
  schema change) can be added if regressions are common.
