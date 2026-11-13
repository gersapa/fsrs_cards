---
title: "0128 — Multiple Choice choices by field name (1–12)"
summary: "Field-based Multiple Choice discovered its choices from the template's hidden choicefields marker. The Fields window only appended newly added fields matching…"
status: "Accepted"
date: "2026-11-12"
---

# 0128 — Multiple Choice choices by field name (1–12)

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** ADR 0046 (field-based Multiple Choice), ADR 0050 (template-driven tokens),
  and the Multiple Choice sections of ADR 0030's defaults.

## Context

Field-based Multiple Choice discovered its choices from the template's hidden
`choice_fields` marker. The Fields window only appended newly added fields matching
`choice_1`–`choice_8`, and the rest of the stack was capped at eight: the
`note_options.position` and `card_presentation_options.display_position` checks allowed
0–7, the `correct` parser accepted only `a`–`h`, and the CSV/workbench letter helpers
mirrored that. A clone that added `choice_9` therefore had a field that was never used as a
choice, and the built-in's eight fields looked like a hard maximum rather than a default.

## Decision

### Choice fields

- In a field-based Multiple Choice note type, the choices are the note-type fields named
  exactly `choice_1` … `choice_12`, sorted by number. The maximum is twelve choices.
- The template's `correct_field` remains authoritative. The `choice_fields` list in the
  render document becomes legacy/informational: discovery no longer depends on it, though
  it may be kept in sync for older readers.
- A field named `choice_13` or higher (or `choice_0`/`choice_01`) is not a choice. Adding
  or renaming to such a name on a field-based Multiple Choice type is rejected with
  “Multiple Choice supports choice_1 through choice_12”; existing such fields are ordinary
  fields and are ignored by discovery.

### Correct letters

- `choice_n` maps to the nth letter: `choice_1` = a, `choice_5` = e, `choice_12` = l.
- The stored `correct` field accepts letters `a`–`l`. Gaps are allowed (`choice_1`,
  `choice_2`, `choice_5`); a correct letter that names a missing choice is invalid.
- At least two non-empty choices are required. The built-in still marks `choice_1` and
  `choice_2` as required fields; clones may require different fields.
- Adding a choice by number does not shift the letters of other choices. Removing a choice
  leaves a gap and makes a `correct` letter that pointed at it invalid.

### Review display

- Review keeps its random display order. Options are labeled `a)`, `b)`, … in display
  order up to `l)`; the back's `Correct answer(s):` line uses those display-order letters.
  The stored `correct` letters are numeric-slot letters and are unrelated to the shuffled
  display positions.

### Defaults and migration

- The built-in Multiple Choice type now has six choice fields: `front`, `choice_1` …
  `choice_6`, `correct`, `explanation`.
- Migration `0043_mc_twelve_choices` (schema 41):
  - Removes `choice_7`/`choice_8` from the shared built-in and updates its template marker.
  - Removes those values from the built-in's notes, strips `g`/`h` from their `correct`
    values, deletes the corresponding `note_options` rows, recomputes `content_hash` and
    `revision`, and refreshes the derived browser/search and retrieval projections.
  - Raises the two option-position checks to `0 <= position <= 11`.
  - The downgrade restores the structural eight-choice built-in and the 0–7 checks but
    cannot restore deleted values; options above position 7 are deleted. The user accepted
    this data loss.
- Existing user clones keep their fields and may use up to twelve choices. New clones of
  the built-in start with six.
- A note's option mirror is re-derived when the note is saved. Pre-existing non-empty
  `choice_9`–`choice_12` values are therefore adopted on the next save; there is no
  retroactive backfill outside the built-in cleanup.

## Consequences

- The CSV contract labels choices by their number (`choice_10` exports as `j)`); strict
  correct cells accept `(a)`–`(l)`.
- The workbench derives choices and correct radios from field names, parses letters
  `a`–`l`, and no longer needs the marker to preview a field-based Multiple Choice type.
- Legacy option-row Multiple Choice types and all non-Multiple-Choice types are unaffected.
- Renaming a choice field out of the `choice_n` pattern removes it from the choice set;
  renamed legacy choice fields are no longer choices.
- A clone whose stored `correct` values were authored against a non-numeric marker order
  should be reviewed after adoption; contiguous `choice_1…n` clones keep their a… letters.
