---
title: "0103 — Virtual All decks row in the Decks section"
summary: "The Decks section header used to be a whole-collection shortcut. It now only collapses, resizes, and reorders the section, so the deck table has no row…"
status: "Accepted"
date: "2026-11-09"
---

# 0103 — Virtual All decks row in the Decks section

- **Status:** Accepted
- **Date:** 2026-11-09
- **Related:** ADR 0057 (query-scoped summaries), ADR 0071 (sidebar-only activity icons),
  ADR 0102 (Decks sidebar section order), `docs/architecture/workbench.md`,
  `docs/product/PROJECT_BRIEF.md`.

## Context

The **Decks** section header used to be a whole-collection shortcut. It now only collapses,
resizes, and reorders the section, so the deck table has no row representing the collection.
Whole-collection access remains through the action-list **All decks** button and the
Overview's **← All Decks** link, but neither is part of the deck tree. The user asked for a
virtual **All decks** deck above the first real deck, behaving like a real deck row but
scoping the Overview to the whole collection.

## Decision

- The DECKS section renders a virtual **All decks** row as the first `<li>` in its tree,
  directly above the first real root. It reuses the deck-row grid, styles, and column width
  rules, and shows New/Learn/Due totals summed from the already rolled-up root counts.
- Clicking the row emits the same `overview.scopeRequested` payload as the action-list
  button (`deckId: null`, `query: ""`, `label: null`). The existing
  `DeckTreeProvider` listener clears the deck highlight and the shell focuses or opens the
  Overview with the whole-collection scope.
- The row is highlighted only while the whole-collection scope is active
  (`deckId === null` and an empty query). Deck selection is not the predicate, because a
  tag or Today query also clears deck selection without representing the whole collection.
- The row is not a deck: it carries no `data-deck-row`, no drag or insert-zone behavior, no
  pin, no context menu, and no edit actions. It works in organize mode exactly like the
  action-list button and never participates in multi-select.
- The action-list **All decks** button stays. The row is the table-level affordance; the
  button remains reachable while the DECKS section is collapsed.
- An empty library still renders the row and its zero totals, with the **No decks yet.**
  hint below the list.

## Consequences

- Two whole-collection entry points coexist: the action list and the deck table. They emit
  the same event, so their behavior cannot drift.
- The scope store is in-memory, so after a reload the row is active again because the
  Overview resets to All Decks. The order of sidebar sections and the row are independent.
- Existing row selectors, drag blocks, pinned rows, and backend/API/schema code are
  unaffected; this is a frontend-only addition.
