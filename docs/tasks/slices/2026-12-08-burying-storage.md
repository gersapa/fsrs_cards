---
title: "Auto sibling burying storage"
summary: "The preset stores the three sibling-burying switches and card_burials records manual vs automatic provenance; nothing hides yet."
status: "Delivered"
date: "2026-12-08"
adrs: "—"
schema: "65"
---

# Auto sibling burying storage

## Objective

DO-1 of the [deck options slice map](../deck-options-slice-map.md): save the three
sibling-burying choices and the provenance an undo needs, before DO-2 makes the switches
hide cards. No queue or review behavior changes in this slice.

## Decisions

- **All three switches default off**, matching Anki; nothing changes until a preset opts
  in.
- **Provenance:** `card_burials.reason` is `manual` or `auto`; an automatic row carries
  `source_log_id` pointing at the review that created it. Deleting that review (undo)
  cascades away exactly its automatic burials. An automatic burial never replaces a manual
  one, so undo cannot remove a user's own burial. A per-review group id was unnecessary —
  the review log id is the group.

## Changes

- `preset_options` gains `bury_new_siblings`, `bury_review_siblings`, and
  `bury_interday_learning_siblings` (boolean, default false). `PresetOptions`,
  defaults, row mapping, out/update schemas, and the API mapping are extended.
- `card_burials` gains `reason` (default `manual`) and nullable `source_log_id` with a
  composite FK to `review_logs` `ON DELETE CASCADE`, a provenance check constraint, and
  a `(user_id, source_log_id)` index.
- `SqlCardBurialRepository.bury` accepts `reason`/`source_log_id`; automatic burials
  return early when a manual burial exists.
- Migration `0068_burying_options_and_provenance`; schema version 64 → 65;
  `EXPECTED_ALEMBIC_REVISION` bumped.
- The three checkboxes remain disabled in the panel until DO-2.
- The OpenAPI snapshot and generated client are regenerated.

## Verification

- `test_preset_options_round_trip` covers default-false and true round-trip.
- `test_migration_0068` covers columns, defaults, checks, FK, index, and downgrade.
- `test_burial_provenance` covers manual-preserved-by-auto and undo cascading automatic
  burials.
- Migration, migration-head, desktop-entry, maintenance, backup, transfer, content API,
  and OpenAPI snapshot tests pass.
- `ruff check` and `mypy src` pass; workbench typecheck passes with the regenerated
  contract.
