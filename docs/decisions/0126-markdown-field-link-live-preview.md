---
title: "0126 — Markdown field editor with live-preview links"
summary: "Fields are edited as raw Markdown in a , so a media link reads as A 27-year-old man comes. The link text is buried in syntax and the UUID is noise; selecting…"
status: "Accepted"
date: "2026-11-12"
---

# 0126 — Markdown field editor with live-preview links

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** ADR 0058 (Markdown and a safe HTML subset) and ADR 0122 (field-text
  undo/redo). ADR 0058 deferred a WYSIWYG editor; this record adds link live preview only.
  ADR 0122's history model remains, with its shortcut listener now matching the editor's
  field wrapper instead of a `TEXTAREA`.

## Context

Fields are edited as raw Markdown in a `<textarea>`, so a media link reads as
`A 27-year-old [man](media:<uuid>) comes`. The link text is buried in syntax and the UUID
is noise; selecting or deleting the link is awkward. A textarea cannot style part of its
content, so rendering the label requires a real editor. The user asked for a
word-processor-like link: show `man` in the normal link style, keep it editable, and remove
the whole link when the word is deleted.

ADR 0058 deliberately kept fields as raw Markdown and deferred a WYSIWYG editor. This
record keeps that storage decision: the editor is a **source-preserving Markdown editor**.
Only inline link syntax is rendered; the stored value is never serialized or normalized.

## Decision

### Editor and dependencies

- NoteEditor fields (Notes panel, Browser embedded editor, floating card editor) use
  `MarkdownFieldEditor`, a CodeMirror 6 editor. Fast Add keeps its plain textareas.
- Added `@codemirror/state`, `@codemirror/view`, and `@codemirror/commands` (all MIT).
  They are imported only through the already-lazy NoteEditor chunk, so the initial shell
  bundle is unchanged. The NoteEditor chunk grew from ~122 kB to 396 kB raw (~36 kB to
  125 kB gzip); the shell chunk and startup path are unchanged. No Markdown
  language/highlighting package is needed; a small pure scanner finds complete inline
  links.
- CodeMirror's own history is **not** installed. `FieldHistory` (ADR 0122) remains the
  undo model; the body-level Ctrl/Cmd+Z listener now runs in the capture phase and matches
  `[data-field-editor]` rather than a textarea. Toolbar edits still commit through
  `commitFields` with a boundary.
- The editor is controlled by the raw `value` prop. User edits emit `onChange`; external
  changes (undo, note load, type change) are dispatched with a suppression flag so the
  history never records them twice.

### Link rendering

- `markdownLinks.ts` scans the document with balanced brackets/parentheses, escaped
  characters, angle-bracket destinations, optional titles, and skips inline code spans and
  fenced code. Images, reference links, autolinks, malformed links, and empty labels are
  left as source.
- For every complete inline link, the editor hides the opening `[`, the closing `]`, and
  the `(target)` range with replace decorations and marks the label with the card-link
  style (accent colour, underline). The label remains real, editable text; the target is
  never shown in rendered mode.
- The per-field `<>` button is now a Markdown-source toggle. It disables the decorations
  for that field, showing the raw `[label](https://example.com)`; it changes only the view, never the
  value, dirty state, or history.
- Backspace/Delete adjacent to a link removes the entire link; a selection inside the link
  is widened to the whole link. If an edit empties the label, a transaction filter removes
  the whole `[](https://example.com)` range. Clicking the label places the caret in it.
- Ctrl/Cmd+click on a rendered `media:` link opens the existing `MediaLinkViewer`;
  Ctrl/Cmd+click on an external link opens it through the platform adapter.
- The raw Markdown remains byte-for-byte the stored value: content hashes, CSV/JSON
  export, Browser columns, search, assistant context, media usage, and card rendering are
  unchanged.

### Layout and windows

- The wrapper matches the old textarea (surface, border, focus ring, font/size/RTL,
  one-line minimum); CodeMirror grows with its content.
- A lightweight owner-document watchdog recreates the CodeMirror view when Dockview moves
  the pane into a popout window, preserving the value, selection, focus, and pending caret
  request. The body shortcut listener moves with the DOM because it is attached to the
  editor element.
- The field history reset points, whitespace-preserving insertion, and toolbar selection
  math are unchanged; only selection capture/restoration moves to the editor handle.

## Consequences

- ADR 0058's “WYSIWYG remains a follow-up” is narrowed: link live preview is implemented;
  full WYSIWYG formatting, HTML storage, and arbitrary styling remain out of scope.
- ADR 0122's model is unchanged, but its textarea-specific listener wording is superseded
  by the `[data-field-editor]` wrapper check. The editor exposes a `data-field-value`
  mirror and a `__cmView` test hook so Playwright can assert the stored source even while
  the link syntax is hidden.
- Existing notes need no migration; the rendered view is display-only.
- Rendered links hide their target from the DOM, so copying a rendered link copies the
  visible label; use the `<>` toggle to copy or edit the raw target.
- Images, emphasis, lists, and other Markdown remain raw in the field. The scanner handles
  inline links only; reference links and bare URLs stay source text.
- A selection crossing a link boundary may leave partial syntax; the transaction filter
  cleans up only empty labels. This is an editing edge case, not a storage problem.
