---
title: "0089 — Pinned live Browse filter and unified semantic scope"
summary: "Browse keeps its sidebar filter inside the search query: a deck, tag, or Today click rewrites the search box, and Clear removes both the text and the filter.…"
status: "Accepted"
date: "2026-11-06"
---

# 0089 — Pinned live Browse filter and unified semantic scope

- **Status:** Accepted; amended by ADR 0099 (the pin holds the full grammar + meaning
  search, the Scope popover is removed, and the semantic mode becomes a meaning field).
- **Date:** 2026-11-06
- **Related:** ADR 0036 (card browser), ADR 0072 (semantic mode), ADR 0078 (Browse menu;
  Create Filtered Deck deferred), ADR 0080 (search settings and Scope),
  `docs/architecture/workbench.md`, `docs/help/browse.md`.

## Context

Browse keeps its sidebar filter inside the search query: a deck, tag, or Today click
rewrites the search box, and **Clear** removes both the text and the filter. The reader
wants to pin a filtered group, clear the box, keep the rows, and then run semantic search
only inside that group. The semantic-only Scope was separate, not persisted, and ignored by
keyword search. ADR 0072 deferred combining a grammar filter with a semantic query in one
Browse surface.

## Decision

- Add one **pinned filter** per profile: a Browser-grammar string stored under
  `fsrs-cards.browse.pinned-filter.v1`, shared by all mounted Browse panels. It is a live
  filter, not a frozen snapshot: new matching cards appear and moved cards leave.
- The search form gains a pin button and a visible chip. Pinning captures the committed
  query into the chip and clears the text box; the rows stay filtered.
- While pinned, sidebar and saved-search filter clicks edit the pin (replace/AND/OR/negate
  exactly as before) and do not touch the text box. Clear clears only the text; the pin has
  its own unpin. Unpinning returns the pin to the search box combined with any typed text,
  so the rows do not jump; a second Clear widens to all cards.
- Keyword rows use `(pin) (text)` with both sides parenthesised so `or`/negation groups do
  not leak. Semantic retrieval sends the pin as its lexical `filter` and the typed text as
  the semantic query; the card projection also passes the pin as `query` with the matched
  `note_ids`, so the scope is always enforced. An empty semantic text shows the pinned rows.
- The existing semantic Scope popover edits the same pin; it gains the previously documented
  custom-filter input. It is available in semantic mode or whenever a pin exists. The left
  filter tree remains inert in semantic mode; the popover/chip is the scope editor there.
- An external Browse search intent (Decks sidebar “Open in Browser”, Today/deck/tag rows,
  Quick Search handoff) clears the pin before applying its query, so the requested filter is
  not silently intersected with an old pin.
- Saved searches save the effective `(pin) (text)` query; applying one while pinned replaces
  the pin. Assistant/bulk contexts use the effective keyword filter.
- No backend, API, or schema change: the grammar, browser `query`, and retrieval `filter`
  already provide the capability.

## Consequences

- `Clear` now means “clear the search text” when a pin is active; the chip is the visible
  reminder and the only way to release the scope in one step.
- Membership is live. A deleted deck/tag leaves an empty table until the pin is removed; the
  chip is always shown, so the state is not silent.
- A frozen snapshot or a stored filtered deck is still not supported. A snapshot would need
  persisted note/card IDs and a retrieval note-ID filter (the browser `note_ids` cap is 200);
  that remains deferred.
- This delivers the grammar-filter + semantic-query composition deferred by ADR 0072 without
  adding a second search grammar.
- Saved searches may now contain combined pin + text expressions; they remain plain grammar
  strings, so transfer and assistant consumers need no change.
