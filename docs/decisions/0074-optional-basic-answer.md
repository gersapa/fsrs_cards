---
title: "0074 — Optional answer on the basic note types"
summary: "The built-in basic, basicreversed, basicoptionalreversed, and basictypeinanswer note types marked both front and back as required. Validation follows those…"
status: "Accepted"
date: "2026-11-05"
---

# 0074 — Optional answer on the basic note types

- **Status:** Accepted
- **Date:** 2026-11-05
- **Related:** ADR 0004 (notes, cards, and built-in note types), ADR 0030 (note-type
  management), ADR 0032 (field customization), ADR 0073 (Fast Add),
  `docs/architecture/domain-model.md`, `docs/architecture/database.md`.

## Context

The built-in `basic`, `basic_reversed`, `basic_optional_reversed`, and
`basic_type_in_answer` note types marked both `front` and `back` as required. Validation
follows those flags on every write path, so a note with a question but no answer was
rejected by the API, the full editor, Fast Add, CSV/JSON import, note-type conversion,
and assistant proposals. Capturing a question first and answering it later is a normal
study workflow; the required flag blocked it everywhere.

## Decision

- Mark `back` optional in the canonical built-in definitions in
  `modules/content/note_types.py` for the four basic types. Cloze's `text` and Multiple
  Choice's `front`, `choice_1`, and `choice_2` remain required.
- Migration `0026_optional_basic_back` (schema 26) updates the shared built-in
  `note_type_fields` rows (`user_id IS NULL`) and is reversible; downgrade restores the
  required flag.
- This is a note-type contract change, not a Fast Add escape hatch: every create, edit,
  import, conversion, and proposal path inherits it through `validate_note_fields`. No
  request flag, special endpoint, or branch on the note-type key is introduced.
- A question-only basic note still generates its normal template cards; the card's
  answer side is empty until the note is completed in the editor. A blank `front` is
  still rejected.

## Consequences

- A profile that materialized a user-owned copy of a built-in type keeps its own field
  flags (ADR 0032); only shared built-ins change.
- Empty-answer cards can enter the new-card queue immediately. The review face shows an
  empty back until the note is edited; the product accepts that capture-first trade-off.
- For `basic_reversed`, a question-only note also generates the reverse card with an
  empty question side. Users who want the forward card only should use `basic`.
  `basic_type_in_answer` cards have an empty expected answer until completed, and
  `basic_optional_reversed` can generate a reverse card with an empty question if
  `add_reverse` is set without a `back`. Fast Add itself always targets the first basic
  type, normally `basic`.
- Tests that assumed the old required error, and the schema-version assertions, change.
