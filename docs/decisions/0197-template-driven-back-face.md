---
title: "0197 — The back face is template-driven"
summary: "Review and both editor previews render only the note type's answer template on the back; repeating the front is opt-in through {{FrontSide}}, with no typed-answer exception."
status: "Accepted"
date: "2026-11-24"
---

# 0197 — The back face is template-driven

- **Status:** Accepted
- **Date:** 2026-11-24
- **Related:** ADR 0135 (Anki template special fields), ADR 0050 (Multiple Choice
  templates).

## Context

ADR 0135 made `{{FrontSide}}` a back-only special field that expands the evaluated
front, and the renderer already resolves it into the answer template. The built-in
Basic templates are `{{front}}` and `{{back}}`, with no automatic repetition.

Review and both editor previews nevertheless rendered the front above the answer on
reveal. The front therefore appeared on every Basic, Cloze, and typed-answer back,
even when the note type's back template did not ask for it. Multiple Choice was
inconsistent: its built-in back template repeats `{{front}}` and `{{choices}}`, and
the review UI already showed only the answer segments on reveal.

The owner's rule: the back side shows exactly what the note type's back template
dictates, with no exception. A template that wants the question repeated uses
`{{FrontSide}}`.

## Decision

- **The back face renders the answer template only.** Review renders
  `answer_segments`; the editor's Back tab and the floating Preview render
  `preview.back`. The question block is removed on reveal for Basic, Cloze, and
  typed-answer cards.
- **`{{FrontSide}}` is the opt-in repetition.** Templates that include it keep the
  evaluated front in the answer content; templates that omit it do not.
- **The stock Basic back templates include `{{FrontSide}}` at the top.** Basic,
  Basic (and reversed card), Basic (optional reversed card), and Basic (type in the
  answer) start their back with `{{FrontSide}}`, a rule, and the answer field.
  Migration `0056_basic_back_front_side` rewrites the shared built-in templates and
  bumps the schema to 54; user-materialized copies keep their own templates.
- **No typed-answer exception.** A typed-answer card's back follows its template.
  The stock template includes `{{FrontSide}}`, so the question stays by default; a
  user who removes it shows only the back field.
- **Typed comparison uses the answer-only render.** Session card content carries
  `typed_answer`, the answer template rendered without `{{FrontSide}}` and without
  the answer rule. The Review comparison checks that text, so repeating the question
  on the back does not make a correct typed answer look wrong.
- **The cards-table export uses the same answer-only render.** The Answer column
  shows the answer content, not the repeated question or the separator rule.
- **Cloze is covered by the same rule.** The cloze answer already contains the full
  revealed text, so the back no longer repeats the masked question above it.
- **Multiple Choice and Image Occlusion are unchanged.** Multiple Choice already
  rendered only the answer segments on reveal, and its back template explicitly
  repeats the front and choices. Image Occlusion already renders one switching card.
- **No backend, template-language, schema, or built-in-template change.** The
  renderer already produced the correct answer content.

## Consequences

- The three UI render paths stop adding the front; `frontSegments` remains in use
  for choice extraction, typed inputs, and selection state.
- The stock Basic-family back templates explicitly repeat the question. Removing
  `{{FrontSide}}` from a back template hides the question; materialized or custom
  copies are not rewritten by the migration.
- Cloze backs no longer duplicate the masked question.
- **Refinement 2026-11-29.** The Browse hover preview now shows only the answer side and
  its dwell is configurable (ADR 0221); it is still not a review back face, and stock
  backs that include `{{FrontSide}}` still repeat the question inside the answer.
- New end-to-end coverage asserts a plain back, the `{{FrontSide}}` opt-in, the
  cloze reveal, typed answers, and the Multiple Choice regression.
