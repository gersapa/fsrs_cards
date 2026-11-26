---
title: "0206 — Remove the deck/subtree default importance tier"
summary: "Remove the deck/subtree default importance source: resolution becomes card > note > c, the Browser bulk menu offers note and card scopes, and migration 0059 drops the field at schema 57."
status: "Accepted"
date: "2026-11-26"
---

# 0206 — Remove the deck/subtree default importance tier

- **Status:** Accepted
- **Date:** 2026-11-26
- **Amends:** ADR 0205 (importance tiers replacing card priority).
- **Related:** ADR 0012 (priority model and session ordering), ADR 0025 (deck/subdeck
  priority weighting), ADR 0015 (weighted review allocation), ADR 0018 (daily-limit
  accounting).

## Context

ADR 0205 introduced a resolution chain of **card > note > nearest deck/subtree default >
c** and a nullable `decks.default_importance_tier` inherited from the nearest ancestor.
The deck default was an implicit third source: it silently changed a card's ordering
value when the card moved between decks, and it duplicated an intent the learner can
express more directly as a note default or an explicit bulk selection. Every card already
falls back to **c**, so the deck tier added indirection without adding a capability.

## Decision

- **Resolution becomes card > note > c.** The note tier remains the default for all
  sibling cards, a per-card override still wins and survives a note-level change, and an
  absent note tier falls back to **c**. There is no deck or subtree importance source.
- **`importance_source` becomes `card`/`note`/`default`.** The `deck` value is removed
  from the API contract, the browser projection check, and the source labels.
- **Remove `decks.default_importance_tier` and the `change_default_importance_tier`
  flag.** `DeckCreateSchema`, `DeckUpdateSchema`, and `DeckOut` no longer carry the field;
  deck create/update ignore a legacy value.
- **Keep branch importance.** `decks.branch_importance_tenths` (1.0–9.9, default 5.0) is
  unchanged and still composes with the card value only in single-deck normal sessions.
- **The Browser bulk menu offers two scopes.** **Set note importance** applies the tier to
  the selected notes so every sibling card inherits it; **Set card importance** writes a
  per-card override for the selected cards, and is the direct/default action because the
  Browser is card-centric. Clearing removes the corresponding override.
- **Migration `0059_remove_deck_default_importance`** drops the column and its check,
  rebuilds each user's browser projection under the new resolver, narrows
  `ck_browser_cards_importance_source` to `card`/`note`/`default`, and bumps the schema to
  **57** (down revision `0058_promote_builtin_note_types`). The downgrade re-adds the
  nullable column and widens the source check, but the previous deck defaults are not
  recoverable.
- **Formats stay v3.** Library JSON, `.fsz`/`.fszd`, and `.fszc` keep their format
  versions. Export omits `default_importance_tier`; import accepts a v3 payload, archive,
  or container that still carries it and ignores the field. Branch importance and
  note/card importance still round-trip.
- **No sibling repository change.** `fsrs_core` scheduling, the optimizer, its contract,
  and `user_priority` scope metadata are unchanged.

## Consequences

- A deck move no longer changes a card's resolved importance; only a note-tier or
  card-override change does. Existing deck defaults are discarded on upgrade and are not
  restored by a downgrade.
- `DeckOut.default_importance_tier` disappears, a breaking API change; old clients that
  send the field are ignored, and the generated client types are regenerated.
- The note editor's former **Inherit** option now means the global **c** fallback and is
  labeled **Default (c)**; the sibling-override warning is unchanged.
- Old v3 archives and library-JSON payloads that contain the retired deck field still
  import; both paths ignore it.
- Ordering and allocation remain the only effects. No due, stability, difficulty,
  retention, interval, daily-limit, review-log, or FSRS parameter changes.
- Tests cover the new resolution chain, the removal of the `deck` source, the note and
  card bulk endpoints, the browser projection repair, the migration up/down, and v3
  import ignoring the retired field.
