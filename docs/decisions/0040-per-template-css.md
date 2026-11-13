---
title: "ADR 0040 — Per-card-type template CSS"
summary: "ADR 0033 stores each card template as a presentation recipe (front/back text, requiresfield, answermode). Styling was previously declared out of scope: the…"
status: "Accepted"
date: "2026-11-01"
---

# ADR 0040 — Per-card-type template CSS

- **Status:** accepted (2026-11-01)
- **Supersedes:** the "per-note-type CSS is not stored" note in ADR 0033's trailing
  guidance about styling.

## Context

ADR 0033 stores each card template as a presentation recipe (front/back text,
`requires_field`, `answer_mode`). Styling was previously declared out of scope: the
workbench theme tokens styled every card. The Cards window exposed a **Styling** tab that
only explained this.

Anki-style card authoring expects the CSS of a card type to live beside its template, so
the learner can style one card type without touching the rest of the library or the
workbench shell.

## Decision

1. Each template stores its own CSS alongside its render recipe, in the template's
   existing `render` JSON under the key `css` (for example `render.css`). No table column,
   migration, or schema version change is required, and the value is bounded by the API
   (20,000 characters).
2. The unit of styling is the **template**, which creates one card type. Individual cards
   never carry CSS; every card of a card type inherits the CSS of the template that
   created it.
3. The Cards window's **Styling** tab edits the selected card type's CSS. Saving writes it
   with the rest of the template list (`PUT /v1/note-types/{id}/templates`).
4. Template CSS is applied only inside a scoped preview. Every selector is rewritten to a
   selector under a private scope class on the preview card, so a template cannot alter
   the workbench or another card type. `body`/`:root` selectors are inert after scoping.
5. Template CSS is applied inside a scoped preview and inside the Review card. Every
   selector is rewritten to a selector under a private scope class on the rendered card,
   so a template cannot alter the workbench or another card type. `body`/`:root` selectors
   are inert after scoping. Review items carry the template's CSS in their content
   (`SessionCardContentOut.css`), which the review build fills from `render.css`.

## Consequences

- The API contract gains an optional `css` field on template writes and a read-only `css`
  on session card content; the OpenAPI snapshot and generated client are regenerated.
- `render.css` travels with templates through clones, renames, and repostions, and is
  removed with a soft-deleted template.
- Arbitrary CSS cannot escape the scoped card; at-rules other than `@media` are ignored
  by the scoping step.
