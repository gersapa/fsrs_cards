---
title: "0050 — Template-driven Multiple Choice virtual fields"
summary: "Field-based Multiple Choice (ADR 0046) still special-cased the card outside the template system. The built-in template carried only question: \"{{front}}\" plus…"
status: "Accepted"
date: "2026-11-03"
---

# 0050 — Template-driven Multiple Choice virtual fields

- **Status:** Accepted
- **Date:** 2026-11-03
- **Amends:** ADR 0046 (rendering and review interaction for field-based Multiple Choice)
  and ADR 0048 (choice-cell CSV prefix). ADR 0007's two-phase review, no-fixed-point
  shuffle, and manual rating remain in force.

## Context

Field-based Multiple Choice (ADR 0046) still special-cased the card outside the template
system. The built-in template carried only `question: "{{front}}"` plus the structural
marker; `build_card_content` replaced the template answer with joined correct-option texts;
the review payload blanked the answer; Review rendered its own option list and letters; and
the Notes, Cards-window, and Preview surfaces each hard-coded MC layout differently. The
Cards window therefore could not express or preview what the review actually rendered, and
the back could not show which letters were correct.

Two related needs surfaced:

1. Multiple Choice should be template-driven like every other card type, with the choice
   list and correct letters positioned, styled, or omitted by the template.
2. A learner may delete the front choice list to turn the card into a free-recall card,
   testing recall rather than recognition.

## Decision

### Virtual tokens

Two **virtual** tokens are recognised only in field-based Multiple Choice templates:

- `{{choices}}` — the choice list. In review it is the shuffled presentation order; in
  previews it is authored slot order with blanks skipped.
- `{{correct_answers}}` — the correct letters in the current display order, letters only:
  `a)`, `b) and e)`, `a), b) and e)`.

They are not note fields: they are not stored, do not appear in Fields…, are not searched,
exported, or imported, and are absent from note payloads. `{{correct_answers}}` is accepted
only in the answer template; the front must not use it. Each token may appear at most once
per template.

The built-in Multiple Choice template becomes:

```text
front: {{front}}\n{{choices}}
back:  {{front}}\n{{choices}}\n{{correct_answers}}
```

The template answer is authoritative for field-based Multiple Choice. The server no longer
replaces it with the joined correct-option texts.

### Rendered segments

The server renders a template into an ordered sequence of segments — `text`, `choices`, or
`correct_answers` — carried by `CardContent` and `SessionCardContentOut`. Text segments
contain the template text with field tokens substituted. Marker segments are filled by the
client:

- `choices`: review uses the served presentation options; previews use authored order.
- `correct_answers`: review computes the letters from the revealed option order; previews
  compute them from authored correctness. It renders nothing before reveal.

Field values are appended as text and never rescanned, so a value containing `{{choices}}`
cannot inject a marker.

### Review interaction

- Selecting a choice is a visual reminder only. Single-answer cards use a radio group;
  multi-answer cards use checkboxes.
- **Show answer** submits the selected option IDs through the existing answer endpoint
  (exact-set correctness and history/statistics unchanged) and then reveals the back.
  Single-answer cards no longer auto-submit on click.
- The back renders the answer template: text, the same choice list with correct rows green
  and selected-wrong rows red, `{{correct_answers}}`, and the Correct/Incorrect verdict.
- The shuffle still happens only when a presentation is served; Show answer never
  reshuffles, and the next served card gets a new order.

### Free-recall mode

When the **front template contains no `{{choices}}`** token, the card is self-graded:

- The front shows the question text only, with no choice controls.
- Show answer reveals the back without an answer submission. All virtual tokens on the back
  are suppressed.
- The back appends an answer key built on the spot:

  ```text
  Correct answer(s):
  a) first correct choice text
  b) second correct choice text
  ```

  Key letters are local to the correct answers, in authored field order (`choice_1`…);
  they are unrelated to display letters or the stored `correct` field.
- Rating submits a normal review without a `presentation_id`; no selected option or
  correctness is recorded. No presentation is served.

Previews use authored slot order for choices; review uses the shuffled presentation order.

## Validation

- Virtual tokens are accepted only when the template is field-based Multiple Choice (has
  `choice_fields` and `correct_field`). Other types and legacy option-row MC reject them as
  unknown fields.
- Duplicate `choices`/`correct_answers` tokens per template are rejected.
- `correct_answers` on the front is rejected.
- A front with no `{{choices}}` is allowed and selects free-recall mode.
- New Multiple Choice card types inherit the marker from the note type's existing MC
  template.

## Compatibility and migration

- Legacy option-row Multiple Choice types keep their existing render and review path and
  reject the virtual tokens. Their review content synthesizes the marker segments so the
  updated client still renders them.
- Migration `0019_mc_template_tokens` updates the shared built-in template and untouched
  user copies whose question/answer still equal the old defaults. Customized copies and
  legacy types are untouched. No note, option, card, presentation, or review-log data is
  converted.
- Schema version 19; `EXPECTED_SCHEMA_VERSION` 19.

## CSV

The app and CSV use `a)` as the choice label. CSV choice cells export `a) text`; the correct
column keeps `(a)`/`(b)(c)`, where parentheses appear only in that column. Import accepts
both `a)` and the legacy `a.`/`b)` prefixes. Display letters, free-recall key letters, and
CSV authored-slot letters are distinct letter spaces.

## Consequences

- `CardContent` and `SessionCardContentOut` gain `front_segments`/`answer_segments`; the
  OpenAPI snapshot and generated client change.
- The Cards window inserts the generated tokens, validates them locally, and gains a
  factory-template restore for Multiple Choice.
- Review, the Notes preview, the Preview window, and the Cards-window preview share a
  segment renderer under `src/noteTypes/`.
- The free-recall key is present in the session payload before reveal, like a Basic answer;
  the client renders it only after Show answer.
- Image occlusion remains out of scope.

## Amendment — 2026-11-04: labelled answer, `explanation`, generated chips

The letter-only back was hard to read because nothing introduced the letters, and the
label could not be translated. This amendment changes the token's contract:

- `{{correct_answers}}` still emits only letters, now comma-separated with no connecting
  word: `c)`, `c), d)`, `a), b), e)`.
- The **label lives in the template** as ordinary text. The built-in back becomes:

  ```text
  {{front}}
  {{choices}}
  Correct answer(s): {{correct_answers}}
  {{explanation}}
  ```

  Authors may translate, restyle, or delete the label. All identifiers stay visible in the
  template so an author can remove any of them.
- **Free-recall:** the front has no `{{choices}}`, so the token middleware renders it as
  empty text. `{{correct_answers}}` is replaced with the generated key rows. When the text
  before the token does not end in a newline, the key starts on the following line:

  ```text
  Correct answer(s):
  a) first correct choice
  b) second correct choice
  ```

  Removing `{{correct_answers}}` from the back removes the key. The old implicit
  `Correct answer(s):` header is gone; the template supplies any label.
- **`explanation` field:** the built-in type gains one optional `text` field named
  `explanation` after `correct` (ordinal 10). It is an ordinary note field: editable,
  searchable, CSV/JSON exported and imported. The built-in back renders it below the
  answer line. It is not required and not backfilled into existing notes; a missing key
  renders empty, so stored `content_hash` values stay valid.
- **Generated chips:** the Cards window shows a **Generated** row under the template
  editor for field-based Multiple Choice: `{{choices}}` on the front and back and
  `{{correct_answers}}` on the back only. A chip inserts the token or removes it when
  present, and is marked while the current template uses it. The insert menu still lists
  both tokens.
- **Compatibility:** migration `0022_mc_explanation` inserts the field and updates the
  **shared built-in** template only. User clones and customized templates are left alone;
  Restore Factory Template is the path to adopt the new default. The migration is
  idempotent, and its downgrade restores the old answer and removes the built-in field
  row without deleting stored explanation values.
- Schema version 22; `EXPECTED_SCHEMA_VERSION` 22.

## Amendment — 2026-11-11: the review control is per card

The review control followed the note type's `allows_multiple_correct` permission, so a
multi-capable type showed checkboxes for every card — including a note with one correct
answer, which then accepted several selections. The control is a property of the served
card, not of the authoring permission:

- The server computes `CardContent.multiple_correct_answers`: true only when the template
  is Multiple Choice, the note type permits several correct answers, and the card's
  correct option set has more than one entry.
- `SessionCardContentOut.multiple_correct_answers` carries it, so the session and stream
  review payloads decide the control without revealing which options are correct
  (`SessionOptionOut.is_correct` stays null until the presentation is answered).
- A card with one correct answer uses one radio group (choosing another replaces the
  selection); a card with two or more uses checkboxes.
- `allows_multiple_correct` keeps its type-level meaning: it gates authoring and the answer
  endpoint's "exactly one choice" rule. Grading is unchanged.
- The note editor's Preview window applies the same per-note rule.
