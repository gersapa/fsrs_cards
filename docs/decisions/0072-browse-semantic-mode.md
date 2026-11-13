---
title: "0072 — Semantic mode in the card browser"
summary: "Browse is a card-level table over GET /v1/browser/cards; semantic retrieval returns note-level hits from POST /v1/retrieval/search. Quick Search already offers…"
status: "Accepted"
date: "2026-11-05"
---

# 0072 — Semantic mode in the card browser

- **Status:** Accepted; amended by ADR 0080 (configurable result count, relevance display
  and order, minimum similarity, and semantic scope), ADR 0089 (the deferred grammar
  filter + semantic query composition is delivered through a pinned live filter), and
  ADR 0099 (the semantic mode is replaced by a grammar field and a meaning field combined
  with AND).
- **Date:** 2026-11-05
- **Related:** ADR 0036 (card browser), ADR 0061 (local semantic retrieval),
  ADR 0064 (Quick Search), ADR 0070 (multilingual embedding model),
  `docs/architecture/workbench.md`, `docs/help/browse.md`.

## Context

Browse is a card-level table over `GET /v1/browser/cards`; semantic retrieval returns
note-level hits from `POST /v1/retrieval/search`. Quick Search already offers a semantic
toggle: it ranks notes by meaning and resolves the selected notes to their cards for
Review. The Browse toolbar had no semantic control, so a user who wanted to search the
whole table by concept had to leave Browse or use the separate **Related** action.

A semantic mode in Browse must keep the table's existing columns, sorting, paging,
selection, drag/drop, and embedded editor. Semantic hits therefore cannot replace the
rows; they select which notes the table lists.

## Decision

- Add a **Semantic search** sparkle icon to the Browse toolbar, next to **Live**. Search
  and Clear stay text buttons; all four controls carry a short `title` tooltip. Live is
  now an icon with the same `aria-pressed` state and persisted preference.
- The semantic preference is profile-local localStorage under
  `fsrs-cards.browse.semantic-search.v1`. The icon is enabled only when
  `GET /v1/retrieval/status` reports `available`; otherwise it is disabled with an
  "unavailable" tooltip. The 200 ms Live debounce and request-generation guard apply to
  semantic searches too.
- In semantic mode the search box text is embedded and ranked by retrieval (up to 30
  notes, the API maximum). The resolved note ids are then passed to
  `GET /v1/browser/cards` through a new optional `note_ids` query filter, so the table
  remains card-level. An empty box lists every card, as in keyword mode.
- While semantic mode is on, the filter sidebar (Saved Searches, Today, Flags, Card
  State, Decks, Note Types, Tags) is inert: rows carry `aria-disabled`, do not edit the
  query, and a short note explains why. They still accept dragged cards where the cards
  already could be dropped. **Save search…** is disabled because the semantic text is not
  a keyword query. A shell `browse.searchIntent` that carries a grammar query (deck, tag,
  or Today) turns semantic mode off before applying it.
- The note-id ranking is cached per committed query and library refresh token, so paging
  or changing the sort column does not re-embed the query.
- If the index is incomplete, a bar below the toolbar shows
  `Semantic index: indexed/total` and an **Index now** button that loops
  `POST /v1/retrieval/index` in bounded batches, matching Quick Search. The index remains a
  derived cache; no note content is written.

## Consequences

- `GET /v1/browser/cards` gains one optional, user-scoped read parameter (`note_ids`) and
  the OpenAPI snapshot/client types must be regenerated. No schema migration, no FSRS
  change, and no change to the search grammar.
- Semantic results are bounded to the 30 closest notes. Within that set the table keeps
  the user's column sort rather than relevance order.
- Filters are intentionally unavailable in semantic mode in this first version. The
  retrieval API keeps its lexical `filter` field for Quick Search, Related Notes, the
  assistant, and the bridge; composing a grammar filter with a semantic query in one
  Browse text box is deferred.
- The Browse and Quick Search semantic toggles are independent profile preferences.
