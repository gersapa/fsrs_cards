---
title: "Card text size preference"
summary: "Front and back faces start at 1em, left aligned; a profile-local 25%–400% scale is adjustable in Appearance and with Ctrl/Cmd +/- or Ctrl/Cmd+wheel."
status: "Delivered"
date: "2026-11-24"
---

# Card text size preference

## Objective

Give the front and back faces the same neutral starting style — `1em`, left
aligned — and let the reader scale that starting size from 25% to 400% without
editing each note type's CSS. The choice is remembered per profile and can be
changed from Settings or with the usual zoom gestures.

## Changes

- **Base face styling:** Review, the Note editor's inline preview, the floating
  Preview, and the template editor preview use `calc(1em * var(--card-font-scale,
  1))` and `text-align: left` for the front and back. Template CSS keeps its
  higher specificity and can still override either.
- **Appearance → Card text size:** a 25%–400% slider, default 100%, with a reset.
  The value is stored profile-locally under `fsrs-cards.card-font-scale.v1` and
  applied as `--card-font-scale` on the document root.
- **Shortcuts:** Ctrl/Cmd + `+`/`-` steps by 5%, Ctrl/Cmd + 0 resets, and
  Ctrl/Cmd + wheel steps. The listeners run in the bubble phase and skip a
  `defaultPrevented` event, so the Media Library thumbnail zoom and image viewers
  keep their own gestures.
- **Detached windows:** the scale and shortcuts are registered for dockview
  popouts and the Note editor's Fields/Card types windows.
- **No backend, schema, API, or scheduling change.**

## Not in this slice

- The Browse hover overview keeps its compact fixed-size two-sided preview.
- No per-note-type font setting; templates keep their own CSS.
- No change to the assistant's own font-size preference.

## Verification

- `pnpm workbench:typecheck` passes.
- The workbench unit suite passes (144 files, 1,254 tests), including the new
  `tests/cardFontScale.test.ts`.
- `e2e/card-font-scale.spec.ts` passes: the Appearance slider, live preview
  scaling, Ctrl/Cmd +/- and wheel, Ctrl/Cmd + 0, and persistence across reload.
- The focused E2E set passes (40 tests) across the editor previews, Review, the
  template editor, and settings.
- `pnpm workbench:build` passes; documentation regenerated and the documentation
  test passes.
