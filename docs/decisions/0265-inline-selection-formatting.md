---
title: "0265 — Inline selection formatting over rendered card and document text"
summary: "A selection toolbar in Review and Documents wraps rendered text in safe inline HTML (bold, italic, underline, strike, five highlights) and saves through existing updates, without contentEditable."
status: "Accepted"
date: "2026-12-16"
---

# 0265 — Inline selection formatting over rendered card and document text

- **Status:** Accepted
- **Date:** 2026-12-16
- **Related:** ADR 0058 (Markdown and a safe HTML subset for card fields),
  ADR 0259 (ad hoc Documents panel), ADR 0257 (clipboard formatting),
  ADR 0258 (selection capture for Quick Note).

## Context

Card fields and document bodies are stored as raw Markdown and rendered through
`CardMarkdown` (react-markdown, rehype-raw, rehype-sanitize). Formatting a word on a
card or in a document meant opening the Notes editor or the document's raw editor.
Learners reviewing cards or reading documents wanted a small selection toolbar — bold,
italic, underline, strikethrough, and highlight colors — that edits the rendered text
in place without a full editor, without losing the Review reveal state, timer, or
session, and with the change saved immediately.

A true WYSIWYG surface would edit the DOM and serialize back to Markdown, which is lossy
for tables, math, images, and raw HTML and would bypass the source-of-truth guarantees.
The Markdown renderer already allows the inline tags and the closed colour/highlight
class vocabulary (`<b>`, `<i>`, `<u>`, `<s>`, `<mark class="hl-…">`) through
`cardSanitizeSchema`.

## Decision

1. **Selection toolbar, not `contentEditable`.** Text stays read-only. When an editable
   `CardMarkdown` renders, a rehype plugin annotates source-faithful text nodes with
   `data-md-start` / `data-md-end`. A selection is resolved back to raw offsets in the
   Markdown source, clipped to the rendered Markdown root when a browser triple-click
   extends the range into adjacent controls. Selections that touch unannotated text
   (entities, escapes), ignored elements (links, code, media, inputs), or more than one
   block are rejected and the menu stays hidden. The menu opens only on right-click: in
   Review the controls sit as the header of the selection context menu (composed above
   Make quick note, Pronounce, and Copy); in the Documents preview the same controls are
   the header of a right-click menu with no extra items. Selecting text alone opens no
   popup.
2. **Source wrappers, exact toggles.** Formatting writes the sanitized inline HTML
   subset around the source range: `<b>`, `<i>`, `<u>`, `<s>`, and
   `<mark class="hl-…">`. A second click on an exact match unwraps it; highlights on an
   exact `<mark>` switch class in place; existing coverage or partial overlaps are
   no-ops instead of nesting duplicates. Exact Markdown emphasis delimiters around the
   selected text (`**`, `__`, `*`, `_`, `~~`) unwrap as well.
3. **Five soft highlight colours.** The highlight palette is red/pink, orange, yellow,
   green, and blue (`hl-red`, `hl-orange`, `hl-yellow`, `hl-green`, `hl-blue`). The
   `--mark-*` tokens are translucent highlighter tints in the default dark theme and
   pastel solids in the light palette block. `hl-orange` is added to
   `CARD_HIGHLIGHT_CLASSES`, the sanitizer class allowlist, `CardMarkdown.module.css`,
   and the default card CSS. Text colour (`aA`) is not part of this decision.
4. **Immediate save through existing updates.** Review applies the format to the owning
   note field (segment text is matched to a field by locating the field's verbatim copy
   in the expanded template segment; ambiguous matches stay hidden) and calls the
   existing note update with only `fields` and `change_importance: false`. Documents
   update the document body with only `body`. No API, OpenAPI, schema, migration, or
   FSRS changes are introduced. Review refreshes the card content with the existing
   content endpoint and shows the refreshed item in place; reveal state, typed input,
   selections, presentation, and the timer/session are untouched.
5. **Scope.** Every rendered text field on a Review card front or answer is editable:
   template text fields and note groups/hints, the legacy question/answer fallback, and
   cloze fields. Cloze answer or hint text maps back into its `{{cN::…}}` slot through
   `mapClozeSelectionRange`, which only edits verbatim runs (literal text, answer text,
   hint text) and rejects the generated `[…]` placeholder or selections crossing a
   cloze marker. Image occlusion, choice option values, typed-answer inputs, and
   non-text blocks are excluded. The Documents preview body is editable; the reading
   panel remains a placeholder. The old Notes-editor round trip is unchanged.

## Consequences

- Formatting is limited to single-block selections and the existing inline-style
  vocabulary; adding text colour or cross-block formatting needs a new decision.
- The editor's Markdown syntax remains canonical; imported cards with raw HTML or
  Markdown emphasis behave conservatively (no duplicate nesting).
- Editing inside a cloze writes safe inline tags inside the cloze slot; the menu does
  not offer formatting on the hidden `[…]` placeholder.
- No new persistence, sync, or export format is needed; `.fsz`/`.fszc` and the
  existing sanitizer already carry the inline wrappers.
