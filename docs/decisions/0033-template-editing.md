---
title: "0033 â€” Editable card templates (card types)"
summary: "ADR 0004 deferred template editing until a template-language decision, and the Cards window was a read-only inspector. Anki's Card Types window lets the user…"
status: "Accepted"
date: "2026-11-01"
---

# 0033 â€” Editable card templates (card types)

- **Status:** Accepted
- **Date:** 2026-11-01
- **Amended:** 2026-11-03 — Multiple Choice template markers are preserved and typed-answer review is now rendered (ADRs 0046, 0049); the generated {{choices}}/{{correct_answers}} tokens are allowed in field-based Multiple Choice templates (ADR 0050).
- **Vocabulary:** follows ADR 0031. A template creates one card type (ADR 0031); the
  Cards window edits the templates of a note type. Field editing is ADR 0032.

## Context

ADR 0004 deferred template editing until a template-language decision, and the Cards
window was a read-only inspector. Anki's Card Types window lets the user add a card type
(copying the current one), rename it, remove it, and reposition it, and edits the front,
back, and styling text. We need the same behaviours without adopting Anki's template
language, because fsrs_cards renders structured render documents (`{{field}}` tokens,
`kind`, `requires_field`, `answer_mode`) and keeps styling in theme tokens.

## Decision

### The Cards window edits templates

`PUT /v1/note-types/{id}/templates` submits the complete ordered template list. Each entry
carries `name`, `original_key` (null for a new template), `question`, `answer`,
`requires_field`, and `answer_mode`. A template absent from the list is removed. The
submitted order defines the template ordinals.

`question`/`answer` are plain template text made of field tokens: `{{field}}` renders the
field's value. Every token must name a current field; an unknown token is rejected, so a
typo cannot silently produce an empty card. The front template must not be empty for
normal note types. `requires_field` is the "generate when this field has text" condition
(Anki's `{{#Field}}â€¦{{/Field}}` condition, simplified). `answer_mode: "typed"` marks the
typed-answer card type and is only valid for basic templates.

Card-type names are trimmed, double quotes are removed as in Anki, and names are unique
per note type. A note type keeps at least one template. Cloze note types keep exactly one
template: it can be renamed, but templates cannot be added or removed, because cloze
cards are generated per deletion ordinal from the single template's field.

### Anki behaviours mirrored

- **Add Card Typeâ€¦** copies the selected template's text, condition, and answer mode,
  appends it, and selects it. Saving creates a card for every existing note whose fields
  satisfy the template (Anki does the same when a card type is added).
- **Rename Card Typeâ€¦** changes the card type name only. Card bindings reference template
  IDs, so no cards change.
- **Remove Card Typeâ€¦** is refused when only one template remains. Confirming
  soft-deletes that template's cards for the profile and hides the template; review
  history remains append-only. The note itself is untouched.
- **Reposition Card Typeâ€¦** takes a 1-based position and reorders the templates.
- **Front / Back Template** tabs edit the render text; **Insert field** appends a field
  token. **Styling** stays informational: card styling uses the workbench theme tokens,
  and per-note-type CSS is deliberately not stored.
- The **Generate when** selector sets `requires_field`; **Type the answer** sets
  `answer_mode`.

### Conventions preserved

- Built-in note types materialize into a user-owned copy on the first template edit, the
  same copy-on-write rule as field editing (ADR 0032). A hidden built-in cannot be edited
  through a stale ID.
- Template rows gain `deleted_at`; list and generation queries ignore soft-deleted
  templates. Removing a template soft-deletes its card bindings for the profile.
- No Anki template language, no CSS injection, no raw colors, and no new panel surface:
  the existing Cards window becomes editable.

## Consequences

- Schema version 16: `card_templates.deleted_at`.
- `NoteTypeTemplateEditSchema`/`note_type_templates_update` in the API; the api-client
  gains `updateNoteTypeTemplates`.
- Saving refreshes the note-type list, follows the materialized copy's key, reloads the
  open note, and closes the window; added card types immediately appear as preview tabs
  and in the review queue after the next session build.
- Typed-answer templates can be authored now; the Review panel still needs the typing
  box (tracked in the roadmap).
