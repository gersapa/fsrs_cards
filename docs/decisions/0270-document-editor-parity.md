---
title: "0270 — Document editor parity with the note field editor"
summary: "Documents share the note editor's Markdown field editor, undo history, clipboard/diagram media pipeline, and formatting toolbar; note-type-only tools remain excluded."
status: "Accepted"
date: "2026-12-17"
---

# 0270 — Document editor parity with the note field editor

- **Status:** Accepted
- **Date:** 2026-12-17
- **Related:** ADR 0058 (Markdown and a safe HTML subset), ADR 0126 (Markdown field
  link live preview), ADR 0240 (SVG diagrams as media), ADR 0253 (clipboard formatting),
  ADR 0259 (ad hoc Documents panel), ADR 0265 (inline selection formatting)

## Context

Standalone documents reuse `MarkdownFieldEditor` (CodeMirror 6), the same raw-Markdown
field editor as the Notes panel. The Documents panel only wired HTML-to-Markdown paste,
though: `MarkdownFieldEditor` installed the default keymap without CodeMirror's
`history()` extension or `historyKeymap`, so Ctrl/Cmd+Z and redo did nothing there and
the Documents toolbar was absent. Pasted SVG diagrams, image files, media-library
inserts, link-to-media, format buttons, and source toggles worked only in the Notes
editor. Learners editing a document reasonably expected the same editing behaviors.

## Decision

1. **CodeMirror history is the field editor's default.** `MarkdownFieldEditor` installs
   `history()`, `historyKeymap`, and an explicit `Mod-Shift-z` redo binding, and exposes
   imperative `replaceRange`, `undo`, `redo`, and `getValue` operations plus an
   `onHistoryChange` callback. Programmatic external value syncs (initial loads, Note
   Editor field-history restores, server responses, and IME composition recovery) are
   annotated `Transaction.addToHistory.of(false)` so they never enter the undo stack.
   The Notes editor keeps its own field-text `FieldHistory` capture listener, which
   continues to own Ctrl/Cmd+Z in its fields; the Documents editor uses CodeMirror
   history directly.
2. **All document edits are transactions.** Toolbar formatting, paste conversion,
   SVG/image insertion, media uploads, and link insertion in `DocumentsPanel` apply
   through the field handle's `replaceRange` (with a non-typing `userEvent` so each
   operation is a discrete undo step). Undo/redo therefore covers typing, paste,
   formatting, and media insertion alike, and the toolbar's Undo/Redo buttons share the
   same stack as Ctrl/Cmd+Z, Ctrl/Cmd+Y, and Ctrl/Cmd+Shift+Z. Ctrl/Cmd+A remains
   CodeMirror's select-all.
3. **Clipboard and media parity.** The body and summary editors use the same paste
   pipeline as note fields: `extractPastedDiagrams` uploads inline SVG/data-URL diagrams
   as `media:<uuid>` references, `pastedHtmlToMarkdown` keeps rich HTML structure, and
   `normalizePastedDollarMath` converts Obsidian-style math. Media files can be pasted,
   dropped, chosen from the library, or uploaded from the device; **Link selection to
   media** wraps selected text in `[text](media:uuid)`, and clicking a `media:` link in
   the editor opens the floating `MediaLinkViewer`.
4. **Toolbar parity without note-type tools.** `DocumentEditorToolbar` mirrors the note
   editor's generic field toolbar: Undo/Redo, bold, italic, underline, strikethrough,
   highlight, text colour, alignment, insert media (library/upload), image URL, open
   media library, insert link, link selection to media, horizontal rule, bullets,
   numbered list, indent/outdent, trademark, and the `<>` Markdown source toggle for
   the focused Body or Summary field. Note-type-only actions (Cloze, Multiple Choice
   correct-answer radios, image occlusion, Fields/Cards/Type settings, capture shortcuts,
   and the card preview window) do not apply to standalone documents and stay excluded.
5. **Preview edit shortcut.** While a Documents preview pane is active, plain
   **E** (no Ctrl/Cmd/Alt/Shift, no repeat or IME composition, not in a text-entry
   target, and with no overlay open) switches it to edit mode and focuses the
   body at the end through the shared field focus request. In edit mode E is
   ordinary text; modified chords keep their browser meanings. Conversely, with
   focus inside the Documents panel in edit mode, **Ctrl/Cmd+W** or **Escape**
   returns to Preview rather than closing the panel, keeping unsaved draft edits
   and marker; an open dialog, menu, or floating window consumes the key first.
6. **Persistence is unchanged.** Documents still save explicitly with Save or
   Ctrl/Cmd+S. Uploads use the existing `POST /v1/media` endpoint and `media.changed`
   event; no API, OpenAPI, schema, migration, or FSRS change is introduced. Media
   usage counts, filters, and the used-by list remain content-based (notes and
   multiple-choice options); documents are not notes and are not yet included in the
   media store's usage report or export.

## Consequences

- Document editing gains standard undo/redo/select-all and the note editor's paste,
  formatting, and media features; the same `MarkdownFieldEditor` improvement is shared
  by both editors.
- Undo history resets when the editor unmounts (for example, switching to Preview),
  which matches the document editor's existing mount-per-mode layout.
- Document media references render through the existing `CardMarkdown`/`MediaEmbed`
  path, but deleting an image used only by a document is not yet blocked by media
  usage tracking; that belongs to a later media-usage decision.
- Pure edit transforms live in `panels/documents/documentEditing.ts` with unit tests;
  E2E covers select-all, undo/redo, toolbar formatting, SVG diagram paste, and
  library insert/link.
