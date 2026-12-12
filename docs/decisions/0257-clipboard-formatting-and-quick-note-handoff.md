---
title: "0257 — Clipboard formatting and Quick Note's full-editor handoff"
summary: "Quick Note keeps basic rich-text formatting on paste and can carry the current draft into the full Notes editor; no rich editor, renderer change, or backend change."
status: "Accepted"
date: "2026-12-11"
---

# 0257 — Clipboard formatting and Quick Note's full-editor handoff

- **Status:** Accepted
- **Date:** 2026-12-11
- **Related:** ADR 0073 (Fast Add as the shell-owned capture dialog), ADR 0082
  (quick note types), ADR 0058 (remote images from clipboard HTML), ADR 0163
  (capture shortcuts), ADR 0256 (global Quick Add).

## Context

Fast Add is a plain-text capture window. Cards already render GFM Markdown, a
sanitized HTML subset, and KaTeX, so a saved field can carry rich content. The
clipboard bridge, however, only converted HTML when the fragment contained a
remote image; copying from ChatGPT or Obsidian otherwise fell back to the rendered
plain text and lost headings, emphasis, links, lists, code, tables, and math.

The dialog also had no way to escalate the current draft to the full editor when
the note needed extra fields. The only full-editor path was the error state shown
when no quick note type was available.

## Decision

### Keep plain textareas

Quick Note does not become a rich-text editor and does not gain a live preview.
The fields stay plain textareas; paste conversion happens on the way in, and the
saved note renders in Review, Browse, and the note editor like any other card.

### Shared DOM-free clipboard bridge

`src/media/pastedHtml.ts` converts clipboard HTML into field Markdown when the
fragment carries meaningful formatting:

- headings, paragraphs and block boundaries, `<br>`, `<hr>`;
- `strong`/`b`, `em`/`i`, `del`/`s`/`strike`, blockquotes, ordered and unordered
  lists, inline code, and fenced code with a `language-*` hint;
- safe `http:`, `https:`, and `mailto:` links; unsafe anchors keep their text;
- remote `https:` images under the existing size and lazy/srcset rules;
- simple tables as GFM tables; complex structures may flatten but keep their text;
- `<u>`, `<mark>`, `<sub>`, and `<sup>` as inline HTML, since Markdown cannot
  express them and the card sanitizer already allows them;
- LaTeX from KaTeX (`span.katex`) and MathJax (`mjx-container`) TeX annotations,
  emitted as `\(...\)` or `\[...\]`.

The converter returns `null` when nothing meaningful was found, so the ordinary
plain-text paste and the existing capture shortcuts keep their native behavior.
The same bridge runs in the full note editor. No new HTML-parsing dependency is
introduced; the bridge stays DOM-free and testable in Node.

### Obsidian inline math

`src/media/pastedMath.ts` normalizes `$...$` to `\(...\)` on paste when the content
clearly looks like math (a TeX command, `^`, `_`, braces, Greek, a single variable,
or a compact formula). Fenced and inline code, display `$$...$$`, and escaped `\$`
are protected. Currency-like text such as `$5 and $10` is left alone. The renderer
itself is unchanged: stored single dollars are still text.

### Full-editor handoff

The footer **Open in editor** chip carries the current draft — fields, note type,
deck, and tags — into the Notes editor. It applies `==answer==` and
`question::answer` first. Quick Note closes and clears its in-memory draft; the
full editor becomes the single source of truth.

The content is held in `src/shell/noteEditorComposeSeed.ts` under a one-shot token
with a 15-second TTL. `note.addRequested` / `note.add` and the Notes panel config
carry only the token, never the content, and the seed is never written to
localStorage or the saved layout. The chip is click-only and skipped by Tab, like
the note-type selector, so the existing question → answer → deck → tags → Save
keyboard path is unchanged.

## Consequences

- Copying a rendered answer from ChatGPT or Obsidian into Quick Note or the full
  editor keeps its basic formatting; no new editor or preview surface is added.
- Complex HTML (merged table cells, deeply nested lists, office-document markup)
  may flatten, but its text is preserved.
- `$...$` math is normalized only on paste; the card renderer still treats stored
  single dollars as text.
- Opening the handoff in an already-open Notes pane replaces that pane's unsaved
  new-note draft, matching the existing **Add note** behavior.
- No backend, OpenAPI, schema, migration, or scheduling change. Notes still go
  through `POST /v1/notes`.
