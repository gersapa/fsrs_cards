---
title: "0198 — Card text size preference"
summary: "Card faces start at 1em and a profile-local 25%–400% scale multiplies that base, adjustable in Appearance and with Ctrl/Cmd +/- or Ctrl/Cmd+wheel."
status: "Accepted"
date: "2026-11-24"
---

# 0198 — Card text size preference

- **Status:** Accepted
- **Date:** 2026-11-24
- **Related:** ADR 0040 (scoped template CSS), ADR 0197 (template-driven back
  face).

## Context

The front and back faces now share a neutral starting style: `1em` text, left
aligned. A note type's own CSS still overrides it. Readers vary in how large they
want card text, and the same preference should apply in Review, both editor
previews, and the template preview without editing each note type.

## Decision

- **Appearance → Card text size** offers 25%–400%, default 100%. The value is
  stored profile-locally under `fsrs-cards.card-font-scale.v1`; it never reaches
  the backend, the library, or the scheduler.
- **The scale multiplies the 1em base.** Card face rules use
  `calc(1em * var(--card-font-scale, 1))`. The variable is set on the document
  root and every registered detached window. Template CSS keeps its higher
  specificity, so a template can still choose a fixed size.
- **Ctrl/Cmd + `+`/`-` step the scale by 5%**, **Ctrl/Cmd + 0** resets it, and
  **Ctrl/Cmd + wheel** steps it. The handlers listen in the bubble phase and
  skip a `defaultPrevented` event, so the Media Library thumbnail zoom and image
  viewers keep their own Ctrl/Cmd gestures.
- **Coverage:** Review, the Note editor's inline Back/Front preview, the floating
  Preview, and the template editor preview. The Browse hover overview keeps its
  compact two-sided presentation.
- **No backend, schema, API, or scheduling change.**

## Consequences

- The preference is per profile and survives reloads; a second window follows
  the storage change.
- At 400% the card face can overflow; the review and preview surfaces already
  scroll.
- The Browse hover overview does not scale with this preference.
- `tests/cardFontScale.test.ts` covers the range, storage, step, and shortcut
  behavior; `e2e/card-font-scale.spec.ts` covers the slider, shortcuts, live
  preview update, and persistence.
