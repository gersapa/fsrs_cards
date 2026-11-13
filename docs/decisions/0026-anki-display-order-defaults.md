---
title: "0026 — Anki-style display order as preset defaults"
summary: "ADR 0012 fixed category order (learning → review → new), a priority/due tie-break, and seeded randomization. The user wants the richer Anki display-order…"
status: "Accepted"
date: "2026-11-01"
---

# 0026 — Anki-style display order as preset defaults

- **Status:** Accepted
- **Date:** 2026-11-01

## Context

ADR 0012 fixed category order (learning → review → new), a priority/due tie-break, and
seeded randomization. The user wants the richer Anki display-order controls available from
a deck's preset, with session-level overrides still possible. These controls affect only
the order of the selected set; they never change plan coverage or daily allowances.

## Decision

- Store five display-order values on `preset_options`, shared by every deck using the
  preset:
  - new-card gather order: deck, deck then random notes, ascending position, descending
    position, random notes, random cards;
  - new-card sort order: card type then order gathered, order gathered, card type then
    random, random note then card type, random;
  - new/review order: mix, before, after;
  - interday learning/review order: mix, before, after;
  - review sort order: due then random, due then deck, deck then due, ascending/descending
    intervals, easy first, difficult first, ascending/descending retrievability, random,
    order added, latest added.
- These are **defaults for a single-deck session**. A session start may override them in a
  later wave. A filtered set spanning decks continues to order by explicit card priority
  and the existing deterministic rules.
- Priority remains the primary ordering term: the display-order values order within the
  chosen priority/weight policy. Randomization changes only order, never coverage.
- The current ADR 0012 queue remains active until the dedicated queue wave; the values are
  persisted now so the UI and preset model are stable.
- Interday learning is treated as a display-order class only; the queue still uses the
  existing learning/relearning selection.

## Consequences

- `preset_options` stores the five values; migration `0010_preset_options_and_suspensions`.
- The queue wave must add tests for every value, preserve seeded replay, and keep daily
  allowances and plan coverage unchanged.
- ADR 0012/0017 ordering clauses are superseded for single-deck sessions once the queue
  wave lands; the ADR records the intended precedence now.
