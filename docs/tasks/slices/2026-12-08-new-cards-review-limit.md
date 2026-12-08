---
title: "New cards ignore review limit"
summary: "A preset switch now lets a deck cap its new cards at the remaining review slots for the study day, while the default keeps the two allowances independent."
status: "Delivered"
date: "2026-12-08"
adrs: "—"
schema: "66"
---

# New cards ignore review limit

## Objective

DO-3 of the [deck options slice map](../deck-options-slice-map.md): give Anki's **New
cards ignore review limit** switch real behavior. The default stays on, which is the
behavior every preset already had: the daily new and review allowances are independent.
When a preset turns it off, a deck introduces at most as many new cards as it has review
slots left for the day.

## Decisions

- **Default on.** Existing presets keep their current behavior; nothing changes until a
  preset opts in.
- **Per-deck coupling.** The cap uses each deck's own resolved review allowance and used
  count, so today-only, deck, and preset limits all compose exactly as they already do,
  and one deck's reviews never gate another deck's new cards.
- **Queue-time minimum.** When the switch is off, `new_remaining` becomes
  `min(new_remaining, review_remaining)` after today's used counts are subtracted. This
  mirrors Anki's queue build: a deck with four review slots left offers at most four new
  cards.
- **No commit-time coupling.** Grading still claims only the new slot. The queue is the
  gate, so a session planned under the old allowance is never rejected mid-way when its
  reviews run out. This matches Anki's queue-time behavior and keeps the existing claim
  contract.

## Changes

- `PresetOptions` gains `new_cards_ignore_review_limit` (default `true`); the
  `preset_options` column, row read/write mapping, out/update schemas, and API mapping are
  extended.
- `SessionService._deck_budgets` resolves each deck's preset options and caps the new
  budget at the review budget when the switch is off. Both session planning and the
  read-only stream queue use this path.
- Migration `0069_new_cards_ignore_review_limit`; schema version 65 → 66;
  `EXPECTED_ALEMBIC_REVISION` bumped. The OpenAPI snapshot and generated client are
  regenerated.
- The deck Options **New Cards** section enables the checkbox and explains the coupling
  and its planning-time scope.

## Verification

- `test_preset_options_round_trip` covers the default-true value and an off round-trip.
- `test_new_cards_ignore_review_limit` covers switch-on independence, exhausted reviews,
  the remaining-review cap, a today-only review limit, started-session planning, and
  grading a planned new card.
- `test_migration_0069` covers the column, default, schema 66, and downgrade.
- Schema-version assertions across migration, maintenance, desktop, transfer, and backup
  tests are updated to 66.
- `ruff check` and `mypy src` pass; workbench typecheck passes with the regenerated
  contract.