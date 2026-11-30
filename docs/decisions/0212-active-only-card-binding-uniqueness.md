---
title: "0212 — Active-only uniqueness for card bindings"
summary: "Schema 61 makes (note, template, ordinal) unique only among active card bindings, so a note-type conversion can return to an earlier type; the Recycle Bin blocks a recreated card key."
status: "Accepted"
date: "2026-11-29"
---

# 0212 — Active-only uniqueness for card bindings

- **Status:** Accepted
- **Date:** 2026-11-29
- **Related:** ADR 0004 (notes, cards, and note types), ADR 0152 (content Recycle
  Bin), ADR 0030 (soft deletion), ADR 0218 (a type change keeps matched
  scheduling).

## Context

`card_definitions` binds a note, a card template, and an ordinal to one FSRS
card, and it is soft-deletable so review history stays append-only. A
note-type conversion soft-deletes every old binding and creates fresh cards
from the target templates. The table carried a full unique constraint over
`(user_id, note_id, template_id, ordinal)`, including deleted rows.

That made converting a note **back** to a type it had used before fail with
`storage rejected the write: duplicate value`: the target template's binding
from the earlier stint was still present, only soft-deleted, so the new active
binding collided with it. The same collision occurs when a card was deleted by
the user and its type is later recreated for the note. Since a template's
identity belongs to its note type, only a repeated conversion (or deletion plus
conversion) exercises the path, which is why the existing conversion tests —
which never returned to the starting type — missed it. Holding the reference
in the Recycle Bin after a failed restore is the same row shape.

## Decision

- **Schema 61 / migration `0063_card_definition_active_unique`** replaces the
  full constraint with a portable partial unique index over the same four
  columns with `WHERE deleted_at IS NULL`. At most one *active* binding exists
  per key; any number of soft-deleted bindings may otherwise share it. The
  downgrade removes the index, keeps one row per key (active first, then the
  newest), and restores the full constraint.
- **The data model states the invariant it enforces.** “One card per
  template/ordinal” is a rule about live cards; deleted bindings are history.
  The model declares the same partial index so `metadata` and migrations agree.
- **The Recycle Bin grows a `card_exists` blocked reason.** A deleted card
  whose note now has an active binding for the same template/ordinal cannot be
  restored without creating a second live card of that type. Listing marks it
  blocked, and `restore_cards` refuses it instead of violating the index.
  Nothing is deleted or merged; the active card is untouched and the bin entry
  stays available for permanent deletion.
- **Conversion behavior is governed elsewhere.** Whether a change rebinds a
  card, adds one, or reactivates an earlier binding is ADR 0218's decision;
  this record only makes the key unique among *active* bindings so any of those
  outcomes can coexist with soft-deleted history. In particular, a learner
  deletion is never reactivated by a conversion (ADR 0218); the new binding
  created instead relies on this index.

## Consequences

- Note-type changes round-trip in any order, including repeated trips, and no
  longer answer 422 with a storage error.
- Libraries may accumulate several soft-deleted bindings per key. Restore,
  merge, and archive paths already deduplicate bindings by key, so this is
  consistent with how imported archives are handled.
- The Recycle Bin API's `blocked_reason` enum gains `card_exists`; the OpenAPI
  snapshot and generated client are regenerated. The workbench renders
  “Restore blocked: the note already has a card of this type.”
- The downgrade can discard duplicate soft-deleted bindings to satisfy the old
  constraint. Only the binding row disappears; its FSRS card and review logs
  are untouched.
