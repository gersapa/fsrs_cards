---
title: "0047 — Positional note-type conversion and editor draft retention"
summary: "ADR 0034 mapped a note's fields onto the target type by field name and converted a saved note as soon as the Type control changed. That lost values whenever…"
status: "Accepted"
date: "2026-11-03"
---

# 0047 — Positional note-type conversion and editor draft retention

- **Status:** Accepted
- **Date:** 2026-11-03
- **Supersedes:** ADR 0034's name-based mapping rule and immediate conversion rule.
- **Amended:** 2026-11-10 — refused targets remain selectable; choosing one opens an
  explanatory message and leaves the picker open on the current type (ADR 0114).
- **Vocabulary:** follows ADR 0031.

## Context

ADR 0034 mapped a note's fields onto the target type by field name and converted a saved
note as soon as the Type control changed. That lost values whenever the two types used
different names for the same position, and it overwrote unsaved editor edits because the
server mapped the persisted note. New-note mode separately rebuilt the field map empty on a
type change, losing everything typed.

The requested rule is positional: target field *i* takes source field *i*.

## Decision

### Positional mapping

`_converted_fields` maps by the declared field ordinal, not by name:

- Target field *i* takes the source field at ordinal *i* (the source type's field order).
- Extra target fields become empty; extra source values are dropped.
- If the caller supplies target fields explicitly, those values win and omitted target
  fields are empty; unknown names are rejected.
- No source field exists in this product; Anki's defaults have none either.

### Conversion happens on Save

The editor stages a type change locally for both new and saved notes. Save sends
`note_type` (when it differs) plus the target-shaped `fields` in one PATCH. The server then
validates, converts, and rebuilds the note's cards. Closing without Save changes nothing.

### Per-type drafts

The editor keeps a per-note-type draft of the field values and the legacy option rows.
Switching type snapshots the current type, restores the target type's snapshot when it
exists, and otherwise maps positionally. Switching back restores the previously typed
values. The Multiple Choice correct marks live in the `correct` field, so the same snapshot
restores the multi-answer radio/checkbox state; a single-answer target is sanitized to at
most one mark without overwriting the multi-answer draft.

The confirmation dialog lists the values that have no target position and states that they
are discarded only on Save.

### Directional Multiple Choice rules

- A **new note** may switch between every note type; the per-type drafts preserve the
  content.
- A **saved note** may change from any default type to Multiple Choice; the editor warns
  because the positional map can move the old second field into `choice_1` and the choices
  and correct answer may still need filling.
- A saved Multiple Choice note may not change to a non-Multiple-Choice type (422; the picker
  disables the target with a reason).
- A single-answer MC note may change to a multi-answer clone; a multi-answer note may not
  change to a single-answer type (422; the picker disables the target).
- A target that generates no card, or leaves a required/MC field invalid, is refused without
  changing the note.

## Consequences

- `PATCH /v1/notes/{id}` keeps accepting `note_type` and `fields`; the mapping rule changes.
- The Notes panel and the browser's embedded editor share the behavior through
  `NoteEditor`.
- Field renaming within a type still migrates values by name; only the cross-type conversion
  is positional.
- Rich text, media, math, and HTML source remain disabled (ADR 0035); the preserved content
  is plain text and cloze syntax.
