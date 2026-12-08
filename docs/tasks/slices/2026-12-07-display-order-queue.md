---
title: "Display Order drives the queue"
summary: "The five deck-preset Display Order values now order a single-deck review queue: gather, sort, placement, interday learning, and review sort."
status: "Delivered"
date: "2026-12-07"
adrs: "0026"
---

# Display Order drives the queue

## Objective

The deck preset stored five Anki-style Display Order values, and the options panel exposed
them, but the queue ignored them. ADR 0026 deferred applying them to a dedicated
display-order queue wave. This slice lands that wave for the scopes the ADR defines.

## Changes

- **Scope:** a scope with exactly one deck and no tag, group, explicit cards, query, or RSD
  resolves the five values from the deck's preset. Multi-deck, filtered, and weighted sets
  keep the legacy ADR 0012/0017 order.
- **Resolution and persistence:** the ordinary review stream applies the preset values;
  a started session resolves them when it starts and stores them in `settings_json`
  (settings schema 3), so later preset edits do not reorder a running session.
- **New cards:** gather order selects which new cards enter the allowance (deck order,
  note added order, random notes, or random cards), then new sort order orders the block.
- **Placement:** new/review and interday/review order place blocks before, after, or
  proportionally mixed into reviews. Interday learning is a learning card whose last
  review was on an earlier study day; same-day learning stays first.
- **Review order:** due/random, due/deck, deck/due, intervals, difficulty, retrievability,
  random, added, and latest added. Retrievability is computed by the fsrs_core engine.
- **Precedence:** importance stays the primary key; the preset key orders within
  importance bands. Display-order random tie-breaks are seeded and do not layer the
  band-shuffle randomization mode on top.
- No database migration: the preset columns already exist and only the session settings
  JSON gains a key.

## Verification

- Unit queue tests cover every placement and sort option plus seed replay.
- Integration tests cover the single-deck stream, multi-deck legacy ordering, stored
  session settings, and gather-order selection.
- `ruff check src tests`, `mypy src`, and the scoped session suites pass.
- The architecture documentation test passes after the scheduling and help updates.
