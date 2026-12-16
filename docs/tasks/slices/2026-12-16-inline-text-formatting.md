---
title: "Inline selection formatting during Review and Documents reading"
summary: "Right-click selected text in Review or the Documents preview for a format menu (bold, italic, underline, strike, five highlights) that saves inline Markdown in place; Review state stays untouched."
status: "Delivered"
date: "2026-12-16"
adrs: "0265"
schema: ""
---

# Inline selection formatting during Review and Documents reading

## Objective

Let a learner format selected text on a Review card (question or answer) or in the
Documents reading preview — bold, italic, underline, strikethrough, and five highlight
colors — from a right-click composed menu, saved to the note field or document body
without opening the Notes or Markdown editor and without leaving the review surface.

## Decisions

- Add `noteTypes/inlineFormat.ts`: pure source transforms using the sanitized inline
  HTML subset (`<b>`, `<i>`, `<u>`, `<s>`, `<mark class="hl-…">`), exact-match toggles,
  Markdown delimiter unwrapping, partial-overlap and duplicate-nesting rejection,
  verbatim field-copy mapping for expanded Review segments, and cloze mapping
  (`mapClozeSelectionRange`/`locateNoteFieldSelection`) for text inside `{{cN::…}}`
  slots and hints.
- Add `noteTypes/sourceOffsets.ts` and `noteTypes/inlineFormatSelection.ts`: editable
  `CardMarkdown` annotates source-faithful text nodes via a rehype plugin; selection
  resolution rejects unannotated text, links, code, math, media, inputs, and
  cross-block ranges, and computes active formats from the rendered DOM.
- Add `noteTypes/SelectionFormatMenu.tsx`: the two-row toolbar with four style toggles
  and five highlight swatches (red/pink, orange, yellow, green, blue), rendered as the
  header of the right-click selection menu. Selecting text alone opens no popup.
  `CardMarkdown` clips a range to its root when a browser triple-click extends it past
  the paragraph, then opens the surface's right-click menu. In Review the composed
  Selection menu puts format controls on top of Make quick note, Pronounce, and Copy;
  in the Documents preview the right-click menu carries the same header.
- Highlight palette: add `hl-orange` to `CARD_HIGHLIGHT_CLASSES` and the sanitizer
  allowlist; tune `--mark-*` tokens in `tokens.css` (translucent light tints in the dark
  theme, pastels in the light block); add `hl-orange` rules to `CardMarkdown.module.css`
  and the default card CSS.
- Review: `TemplateSegments` (markdown parts, hints, and note groups), the fallback
  `CardMarkdown` surfaces, and cloze question/answer fields receive a formatting
  resolver; applying a format updates only note `fields` with
  `change_importance: false`, refreshes content via the existing review card-content
  endpoint, and shows it in place using the returned-card mechanism. Reveal state,
  timer, typed input, selection, presentation, and session are untouched. Image
  occlusion, choice options, typed inputs, and non-text blocks are excluded.
- Documents: the Preview body is editable through the right-click formatting menu;
  formatting saves only `body` through the existing document update and keeps other
  locally dirty fields for the normal Save button.
- No backend, OpenAPI, schema, migration, FSRS, or generated-client changes.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/inlineFormat.test.ts tests/cardInlineFormatMarkup.test.ts tests/selectionFormatMenu.test.ts`
- `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/inline-formatting.spec.ts --workers=1 --project=chromium`
  (right-click composed Review menu on front/back and triple-clicked line, cloze
  answer formatting, Documents preview right-click save).
- Full suite: `pnpm --filter @fsrs-cards/workbench test`.
- Typecheck: `pnpm workbench:typecheck`; build: `pnpm workbench:build`.
- Docs: `pnpm docs:generate`, then `uv run pytest tests/architecture/test_documentation.py -q`
  from `apps/api`.
- Manual browser/desktop check remains for live DOM selection/positioning (the unit
  environment has no DOM).
