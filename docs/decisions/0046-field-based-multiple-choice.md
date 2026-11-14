---
title: "0046 — Field-based Multiple Choice and multi-select presentations"
summary: "ADR 0007 put Multiple Choice options in a normalized noteoptions table and stored only prompt in note fields. The requested authoring model treats the choices…"
status: "Accepted"
date: "2026-11-03"
---

# 0046 — Field-based Multiple Choice and multi-select presentations

- **Status:** Accepted
- **Date:** 2026-11-03
- **Amended:** 2026-11-03 — template-driven virtual choice/correct-answer tokens,
  select-then-reveal review, and the self-graded free-recall mode are defined by ADR 0050.
  The field model, marker, validation, mirror, and shuffle remain.
- **Supersedes:** ADR 0007's storage/authoring sections and its single-selection
  presentation model. The two-phase review, no-fixed-point shuffle, and manual rating
  remain.
- **Vocabulary:** follows ADR 0031.

## Context

ADR 0007 put Multiple Choice options in a normalized `note_options` table and stored only
`prompt` in note fields. The requested authoring model treats the choices as note fields:
`front`, eight fixed choice slots, and a correct-answer marker. The change must preserve
`card_presentations` / `card_presentation_options` foreign keys and review history, and the
default type must accept exactly one correct answer while a clone may accept several.

## Decision

### Fields and marker

The built-in `multiple_choice` note type has these fields, in order:

| Field | Required | Purpose |
|---|---|---|
| `front` | yes | The question stem. |
| `choice_1` | yes | Choice A. |
| `choice_2` | yes | Choice B. |
| `choice_3` … `choice_8` | no | Choices C–H; empty slots are ignored. |
| `correct` | no at the field layer | Canonical correct letters (`c`, `b,c`). The editor never renders it as a text box. |

Its template carries an explicit marker:

```json
{
  "kind": "multiple_choice",
  "question": "{{front}}",
  "choice_fields": ["choice_1", "choice_2", "choice_3", "choice_4",
                    "choice_5", "choice_6", "choice_7", "choice_8"],
  "correct_field": "correct"
}
```

A template is **field-based** when it has this marker and every named field exists. Custom
Multiple Choice types created before this decision (no marker) stay on the legacy
`prompt` + `note_options` authoring path. The Cards window preserves the marker when a
template is edited; the Fields window rewrites `choice_fields`/`correct_field` on rename and
refuses to delete `correct` or reduce the list below two choices.

### Validation

- `choice_1` and `choice_2` must contain text; choices 3–8 are optional.
- Choice text is trimmed and must be unique case-insensitively.
- A choice cell may begin with its slot letter (`a.`, `b)`, …); the letter must match the
  slot and is removed before storage. The editor stores clean text.
- `correct` is parsed from `(c)`, `(b)(c)`, `b,c`, or `bc`; duplicates are rejected and the
  canonical stored form is lowercase, comma-joined, sorted by slot.
- Every correct letter must reference a non-empty slot.
- A single-answer type requires exactly one letter; a multi-answer type accepts one or more.
- The server validates on create, update, type change, and CSV import; the editor mirrors
  the checks live.

### `note_options` is a derived mirror

Fields are authoritative. On every save the server synchronizes one `note_options` row per
choice slot:

- `position = slot - 1` always; positions are never compacted.
- A missing slot row is inserted.
- An unchanged text/correctness row is not written, so `updated_at` does not move and
  unserved presentations are not invalidated.
- A changed slot updates the row in place; a refilled empty slot revives its soft-deleted
  row, keeping the option ID and its historical presentation references.
- An emptied slot soft-deletes its row. Rows are never hard-deleted.

This preserves the presentation foreign keys, the ADR 0007 no-fixed-point shuffle, and the
audit snapshots.

### Single and multiple answers

- `note_types.allows_multiple_correct` defaults to false. Built-ins carry a nullable
  per-user override in `note_type_user_prefs`; custom types carry the value on their row.
  Cloning copies it.
- The flag is saved through the note-type **options** endpoint, so toggling it on a built-in
  does not materialize a field copy.
- The Fields window shows **“Accepts multiple correct answers (Multiple Choice only)”** below
  the field-option list; the Options window mirrors it. The server rejects enabling it on a
  non-Multiple-Choice type.

### Review presentation

- The review always labels positions `a.`, `b.`, `c.`, … in display order. The letters do not
  move with the content.
- `shuffle_options` assigns every correct option to a random distinct display position first,
  then the distractors fill the remaining positions. The ADR 0007 no-fixed-point retry and
  rotation fallback still apply.
- Authoring controls are radio buttons only. A single-answer type uses one radio group; a
  multi-answer clone uses independent, click-to-clear radio toggles.
- `card_presentation_options.selected` records the chosen set. Serving writes false, answering
  writes the selected rows, and `PresentationOut.selected_option_ids` exposes the set. The
  legacy `selected_option_id` column is backfilled into `selected` by migration 0018.
- The answer endpoint accepts `selected_option_ids`. Correctness is an exact set match; a
  subset or any incorrect option is incorrect. A single-answer type rejects more than one
  selection. Rating is still manual and never derived from correctness.
- `CardContent` / `SessionCardContentOut` expose `allows_multiple_correct`.
  `SessionOptionOut.is_correct` is null and the MC session `answer` is blank until the
  presentation is answered.

### Migration and compatibility

Migration 0018 converts the built-in type (`prompt` → `front`, adds the choice/correct
fields and marker), converts existing notes' active options into choice fields, and enables
the per-user multi-answer flag where a note already had several correct options. Legacy
custom MC types are left on the old path. JSON import reconciles an old payload
(`prompt` + `note_options`) into the new fields. CSV export writes the `a.` prefixes and
`(c)`/`(b)(c)` parentheses so exports round-trip.

## Consequences

- Schema version 18; `EXPECTED_SCHEMA_VERSION` 18.
- `NoteTypeOut` gains `allows_multiple_correct`; the presentation answer contract gains
  `selected_option_ids`; the presentation view gains `selected`/`selected_option_ids`; the
  generated client and OpenAPI snapshot change.
- The option-position exhaustion of the old free-slot allocator no longer applies to
  field-based MC; each slot owns its row for the note's life.
- The multiple-choice CSV option-column API remains only for legacy custom MC types.
- Image occlusion remains out of scope.
