---
title: "0030 â€” Note-type management, default types, and dialog help"
summary: "ADR 0004 made note types, fields, and templates table-backed but left them code-defined and read-only; the Notes panel could not add, rename, or delete a note…"
status: "Accepted"
date: "2026-11-01"
---

# 0030 â€” Note-type management, default types, and dialog help

- **Status:** Accepted
- **Date:** 2026-11-01
- **Amended:** 2026-11-03 — the Multiple Choice default fields, single/multi-answer flag, and typed-answer review are updated by ADRs 0046 and 0049.
- **Vocabulary:** note, note type, template, card type, and card follow ADR 0031.

## Context

ADR 0004 made note types, fields, and templates table-backed but left them
code-defined and read-only; the Notes panel could not add, rename, or delete a note
type. Anki's own windows (Choose Note Type, Note Types, Options for {type}) show the
workflow users expect: a filtered picker above the editor, a manager that can add a
note type by copying an existing one, rename it, delete it, and edit per-type options
(LaTeX header/footer and the dvisvgm switch). Anki's stock types are Basic, Basic (and
reversed card), Basic (optional reversed card), Basic (type in the answer), and Cloze;
this product adds Multiple Choice.

Anki implements these behaviours in its note-type templates: an optional reverse card
lives in a `{{#Add Reverse}}â€¦{{/Add Reverse}}` conditional, and a typed answer uses
`{{type:Back}}`. A template produces a card only if it can render from the note's
non-empty fields. Anki's note-type dialogs also carry a Help button; this product
rejects Help buttons in favour of contextual help.

## Decision

### Default note types

Six built-ins ship, mirroring Anki's Basic family plus this product's multiple choice:

| Key | Name | Fields | Cards |
|---|---|---|---|
| `basic` | Basic | front, back | 1 |
| `basic_reversed` | Basic (and reversed card) | front, back | 2 |
| `basic_optional_reversed` | Basic (optional reversed card) | front, back, add_reverse | 1, or 2 when `add_reverse` holds text |
| `basic_type_in_answer` | Basic (type in the answer) | front, back | 1, presented with a typed-answer box |
| `cloze` | Cloze | text | 1 per cloze ordinal |
| `multiple_choice` | Multiple Choice | prompt (+ authored options) | 1 |

Image occlusion is deliberately excluded: it needs an image-mask editor and is a
separate product decision. The product brief is revised to match this table.

### Ownership model

- Built-in note types are one shared row per type (`note_types.user_id` is NULL).
- Per-user renames and LaTeX options live in `note_type_user_prefs`, one row per
  (user, note type), created lazily on the first change. The same row's `hidden` flag
  removes a built-in from that user's list, so deleting a built-in never affects
  another profile.
- Custom note types are ordinary `note_types` rows owned by their profile
  (`user_id` set). They share the global unique `key` namespace by generating keys
  from the name plus a random suffix.
- There is no per-user copy of every built-in: that would churn the schema (batch
  table rewrites on SQLite) and duplicate rows for every profile.

### Management rules

- **Add** clones an existing note type: the user supplies a name and the type to copy.
  Fields and templates are copied with new template IDs. Editing fields and templates
  remains deferred to the template-language decision (ADR 0004).
- **Rename** changes the display name only; the `key` is stable.
- **Delete** is refused while any note references the type â€” including soft-deleted
  notes, because purge is still deferred. Deleting a built-in hides it for that user;
  deleting a custom type removes its rows.
- **Options** stores a LaTeX header, footer, and dvisvgm flag per note type. The
  defaults are Anki's `\documentclass[12pt]{article}â€¦` header and `\end{document}`
  footer. Cards do not render math yet; these values are metadata for a later math
  decision.

### Card generation is template-driven

`_generation_specs` no longer switches on the note-type key. Each template's
`render` document declares its `kind` (`basic`, `cloze`, `multiple_choice`), an
optional `requires_field` (the simplified equivalent of Anki's conditional section),
and an optional `answer_mode` (`typed`). A cloze template yields one card per ordinal;
every other template yields one card unless its required field is blank. Cloned and
custom types therefore behave exactly like the built-ins. `CardContent` and session
items expose `kind` and `answer_mode`, so presentation no longer keys off the
note-type name.

### Windows and help

- **Choose Note Type** opens from the Type control (new notes only; a saved note keeps
  its type). It has a Filter box, the note-type list, and Choose / Manageâ€¦ / Cancel.
- **Note Types** lists each type with its note count and offers Addâ€¦, Renameâ€¦,
  Delete, Optionsâ€¦, and Close. Add and Rename use a small name window.
- **Options for {type}** holds the LaTeX header, footer, and dvisvgm switch with
  Save and Cancel.
- All three float over the panel, center themselves, and are resizable from the
  bottom-right corner.
- No dialog has a Help button. A `?` icon in the dialog header puts a one-line
  explanation in the workbench status bar on hover or focus and opens the matching
  page under `docs/help/` in the browser on click.

## Consequences

- Schema version 14: `note_types` gains `user_id` and LaTeX columns;
  `note_type_user_prefs` is added; the two new built-ins are seeded.
- `GET /v1/note-types` is user-scoped and reports `kind`, `is_builtin`, `note_count`,
  and the LaTeX options. New endpoints: create, rename, options, and delete.
- JSON export/import carries the user's visible note types; import recreates custom
  types that the payload defines.
- Typed-answer cards are authored and generated now, but the Review panel does not yet
  render the typed-answer box; it still shows reveal-then-rate. That presentation is
  the next card-type task.
- Reviewing a note type whose template requires a blank field simply produces no card
  for that template, matching Anki's behaviour.

## Amendment - 2026-11-11: panel actions, restore, and list width

The Note Types panel keeps its hamburger menu and now orders it: Clone, Rename, Delete, a
horizontal divider, Restore. Separating the recovery action from the actions on the
selected type follows the usual menu grouping and keeps Restore from being hit by accident.

- Clone copies the selected type (the panel no longer offers New with a free source
  choice) and opens a name window prefilled with "<Name> (copy)" (then "(copy 2)").
- Rename keeps the name window.
- Delete always opens a warning dialog. Deletion is still refused while any note,
  including a soft-deleted note, references the type; the dialog disables Delete when the
  active note count is non-zero and shows a server refusal otherwise.
- Restore lists the shared built-ins, including hidden ones, with a Hidden/Modified/Default
  status. Restoring deletes that profile's `note_type_user_prefs` row, so the built-in
  becomes visible again and its factory name, LaTeX options, multi-answer flag, and
  quick-add value return. Customized copies and their notes are not touched. If a copy
  already holds the factory name, the restored type becomes "<Name> (restored)"
  ("(restored 2)", ...).
- The list pane is draggable between 200 and 520 px and remembers its width in this
  browser under `fsrs-cards.note-types.list-width.v1`.
