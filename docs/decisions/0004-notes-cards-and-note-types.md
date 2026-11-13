---
title: "0004 — Notes, cards, and built-in note types"
summary: "Anki's note/card split is a core requirement: a note is authored content, a card is a reviewable unit with independent memory state. Users must be able to…"
status: "Accepted"
date: "2026-10-31"
---

# 0004 — Notes, cards, and built-in note types

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

Anki's note/card split is a core requirement: a note is authored content, a card is a
reviewable unit with independent memory state. Users must be able to generate several
cards from one note and delete a card without deleting the note.

## Decision

- `notes` store `note_type_id`, validated field JSON, and a deck.
- `card_definitions` link one note and one template to one FSRS card. `fsrs_card_id` is
  unique per user.
- Built-in note types in v1: Basic, Basic+Reversed, Cloze, Multiple Choice.
  - Basic: one forward card.
  - Basic+Reversed: forward and reverse cards.
  - Cloze: one card per cloze ordinal created at authoring time.
  - Multiple Choice: one card; see ADR 0007.
- Note types, fields, and templates are stored in tables even though v1 types are
  code-defined, so custom types can be added without a schema fork.
- Deleting a card deletes only its card definition and FSRS card. Deleting a note deletes
  all cards generated from it.
- v1 deletion is soft deletion (`deleted_at`) so review logs stay append-only; deleted
  cards leave queues, reviews, and statistics. Physical purge is deferred.
- Editing content never touches FSRS state.

## Consequences

- Every content operation must consider all templates, not just the first card.
- Uniqueness `(user_id, fsrs_card_id)` and `(user_id, note_id, template_id)` are required.
- A future custom note-type editor needs a template-language decision; the schema is
  ready before the editor.
