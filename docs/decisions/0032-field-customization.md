---
title: "0032 â€” Editable note-type fields and copy-on-write built-ins"
summary: "ADR 0004 left note-type fields code-defined and read-only; the Fields window was an inspector with Add/Delete/Rename/Reposition disabled. Anki's Fields dialog…"
status: "Accepted"
date: "2026-11-01"
---

# 0032 â€” Editable note-type fields and copy-on-write built-ins

- **Status:** Accepted
- **Date:** 2026-11-01
- **Amended:** 2026-11-03 — Multiple Choice choice and correct fields are structural and protected (ADR 0046).
- **Vocabulary:** follows ADR 0031.

## Context

ADR 0004 left note-type fields code-defined and read-only; the Fields window was
an inspector with Add/Delete/Rename/Reposition disabled. Anki's Fields dialog edits the
field list and each field's description, font, size, sort flag, RTL flag, HTML-editor
flag, collapse flag, and search exclusion, and renaming a field updates the card
templates. fsrs_cards is per-user (one local profile today, hosted later), so editing a
shared built-in row in place would leak one profile's changes into every other profile.

## Decision

### The Fields window edits fields

`PUT /v1/note-types/{id}/fields` submits the complete field list. Each entry carries
`original_name` (null for a newly added field), the new `name`, and the field's
metadata: description, font name, font size, HTML editor, RTL, collapse, and exclude
from search. The submitted order is the new ordinal order. A field absent from the list
is deleted. `sort_field_index` chooses the browser sort field.

The description field is stored empty when the user leaves it alone: the per-field hint
("Question or promptâ€¦") appears only as an input placeholder, never as saved text.

Validation mirrors Anki's `fix_name`: strip surrounding whitespace and leading `#/^`,
remove `{`, `}`, `:`, and `"`; an empty name is rejected; names are unique
case-insensitively and at most 50 characters. The service refuses an unknown
`original_name`, a duplicate original, and more than 100 fields. Deleting the field a
cloze template renders (its `render.field`) is rejected.

### Field changes propagate

- **Rename:** every note of that type has its `fields` JSON key moved from the old name
  to the new one, and each template's `question`/`answer` tokens, `requires_field`, and
  cloze `field` are rewritten. Renames are applied in one pass over the original keys, so
  swapping two names in a single save keeps both values.
- **Delete:** the key is removed from each note's `fields` JSON and the token is removed
  from template render strings. Deleting a card type's `requires_field` drops that
  condition so the template keeps producing cards.
- **Add:** existing notes gain an empty value for the new field, so every note of a type
  carries the full field set.
- `required` is preserved for existing fields and false for new ones; it is not exposed
  in the dialog.

Field metadata lives on `note_type_fields` (description text, font name, font size,
html_editor, rtl, collapsed, exclude_from_search) and the sort field lives on
`note_types.sort_field_ordinal`. RTL and the editing font are applied to the editor's
textareas; collapse and search exclusion are stored for future browser/search work.

### Copy-on-write for built-ins

Editing the fields of a shared built-in first materializes a user-owned copy:

1. Copy the note type, its fields, and its templates with new IDs and a user-unique key.
   The generated key is a slug plus a short suffix, trimmed to the 40-character key
   width, so a long note-type name still yields a usable type.
2. Move the user's notes to the copy (`notes.note_type_id`) and their card bindings to
   the copied templates (`card_definitions.template_id`).
3. Hide the shared built-in for that profile (`note_type_user_prefs.hidden`).
4. Apply the field edit to the copy.

The copy keeps the display name and the effective LaTeX options. This is the same model
as an Anki collection owning its note types, without a schema rewrite. Custom note types
are already owned and skip the copy step.

## Consequences

- Schema version 15: new `note_type_fields` metadata columns and
  `note_types.sort_field_ordinal`.
- `NoteTypeFieldOut` exposes the metadata and a `sort_field` flag; the api-client gains
  `updateNoteTypeFields`.
- After saving fields, the Notes panel refreshes the note-type list, follows the
  materialized copy's key, migrates its draft values, and reloads the open note; the
  saved note's content is unchanged because the server already moved the keys.
- Field editing stays limited to text fields; card templates remain read-only (ADR
  0004). Adding a field does not add it to any template yet â€” template editing is the
  next task.
