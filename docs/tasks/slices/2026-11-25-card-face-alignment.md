---
title: "Default card face alignment"
summary: "No-CSS card faces start left aligned with a shared front/back first-line origin across the template editor, Review, and the editor previews; template CSS still overrides."
status: "Delivered"
date: "2026-11-25"
---

# Default card face alignment

## Objective

Stop the UI from centering a note type that has no CSS, and make the front and
back first template lines start at the same left/top position in every card
face. The note type's own CSS must still be able to override the alignment.

## Changes

- **Shared card base:** `base.css` gives the global `.card` class
  `text-align: left`. The template editor, Review, the inline Note preview, the
  floating Preview, and QuickSearch all render a `.card` element.
- **Left reading column:** `TemplateSegments` uses `margin-inline: 0` (keeping
  `max-width: 80ch`); the template-editor, Note-editor, Review, and
  Browse-hover wrappers no longer use auto margins to center the text.
- **Template override preserved:** the face wrappers no longer set `text-align`,
  so the note type's scoped `.card` rule (two classes) wins over the base
  `.card` rule (one class). A template that centers its card still centers.
- **Shared first line:** the template editor's `BACK` label is preview chrome,
  not a card line. It is removed from the card flow; the front and back wrappers
  use the same top margin, line-height, and card padding.
- **Browse hover:** its two-sided overview gets `text-align: left` directly
  because it has no `.card` element; its stacked layout is unchanged.
- No backend, schema, API, or scheduler change.

## Not in this slice

- No change to the template CSS scoping model.
- No vertical alignment rule for the Browse hover's stacked front/back overview.
- No change to the card font scale or template language.

## Verification

- `pnpm workbench:typecheck` passes.
- The workbench unit suite passes (146 files, 1,263 tests).
- `pnpm workbench:build` passes.
- `e2e/card-face-alignment.spec.ts` passes: the template editor, inline Note
  preview, and Review first lines share their left/top origin for a no-CSS card,
  the computed alignment is `left`, and a template `.card { text-align: center; }`
  still centers.
- The focused E2E set passes (64 tests): notes editor, template back face,
  Review summary/stream, Multiple Choice templates, note-type changes, card font
  scale, and media.
- Documentation regenerated; the documentation test passes.
