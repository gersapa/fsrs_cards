---
title: "0203 — Default card face alignment"
summary: "No-CSS card faces start left aligned with a shared front/back first-line origin; the note type's scoped CSS can still override the alignment."
status: "Accepted"
date: "2026-11-25"
---

# 0203 — Default card face alignment

- **Status:** Accepted
- **Date:** 2026-11-25
- **Related:** ADR 0198 (card text size preference), ADR 0040 (scoped template
  CSS).

## Context

A note type with no CSS rendered its template text as a centered reading column.
The centering came from the UI, not the note type: `TemplateSegments` gave the
output `max-width: 80ch; margin-inline: auto`, and each face wrapper added
`margin: 0 auto`. The template editor also put a visible `BACK` label and a flex
gap above the back output, so the back's first line did not share the front's
origin.

The owner wants every default card face to start left aligned, with the front and
back first content line at the same left/top position, in the template editor,
Review, and both editor previews. A note type's own CSS must still be able to
override the alignment.

## Decision

- **One low-specificity card base.** `base.css` gives the global `.card` class
  `text-align: left`. The template editor, Review, the inline Note preview, the
  floating Preview, and QuickSearch all render a `.card` element.
- **The note type's CSS wins.** The scoped template CSS is
  `.previewScope .card` / `.cardScope .card` (two classes), while the base is
  one class. Face wrappers do **not** set `text-align`, so a template that centers
  or right-aligns its card is followed.
- **Left reading column.** `TemplateSegments` and the face wrappers use
  `margin-inline: 0` instead of auto margins; `max-width: 80ch` remains as the
  reading measure. The Browse hover overview gets `text-align: left` directly
  because it has no `.card` element.
- **Shared first line.** The template editor's `BACK` label is preview chrome,
  not a template line. It is removed from the card flow (the Back tab already
  names the side), and the front/back wrappers use the same top margin,
  line-height, and card padding. The first template line then starts at the same
  left/top position on both faces.
- **No backend, schema, API, or scheduler change.**

## Consequences

- A no-CSS card is left aligned in every face; the template editor Front/Back
  previews share their first-line origin.
- Template CSS keeps its override; a `.card { text-align: center; }` template
  centers as before.
- Wide cards no longer center the 80ch reading column; it sits at the left.
- The Browse hover overview is a stacked two-sided view, so only its text
  alignment is normalized; vertical equality is a property of separate
  front/back views.
- `e2e/card-face-alignment.spec.ts` measures the first-line origin in the
  template editor, the inline Note preview, and Review, and checks the template
  override.
