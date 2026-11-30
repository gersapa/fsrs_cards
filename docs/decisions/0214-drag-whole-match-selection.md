---
title: "0214 — A drag applies the whole-match selection"
summary: "Dragging a row inside a whole-match selection drags every matching card, plans the drop against the resolved match rows, and splits bulk and undo/redo requests at the API's 500-id cap."
status: "Accepted"
date: "2026-11-29"
---

# 0214 — A drag applies the whole-match selection

- **Status:** Accepted
- **Date:** 2026-11-29
- **Amends:** 0158 (browser whole-match selection; drag narrowed the set to the pressed
  row).
- **Related:** 0036 (card browser selection), 0063 (drag targets and per-card/per-note
  semantics), 0065 (drag confirmation preferences).

## Context

ADR 0158 made **Select all N matching** resolve every match across pages into one action
selection. It also said a drag narrows that selection to the pressed row, and the panel
implemented that by clearing the match set in `dragstart` and dragging only that row.

In use this is a trap. A user who selects every matching card and then drags a row onto a
deck expects the whole selection to move; instead the highlight disappears (the match set
is cleared), one note moves, and a drop on a deck that already holds that one note reports
nothing at all. The Browse help already promised that dragging a row that is part of the
selection updates the whole selection, so the panel and the help disagreed. Manual block
and page selections drag as a set, which made the whole-match case look broken by
comparison.

Two mechanics blocked the obvious fix. Drop planning filtered the dragged cards against
`page.items`, so notes resolved from other pages were dropped as "stale"; and every drop
issued exactly one bulk request, while the API accepts at most 500 ids per request and a
whole-match set can reach the 5,000-row cap (ADR 0216).

## Decision

- **The drag payload is the action selection, unchanged.** A row inside the selection
  (page selection or whole-match selection) drags every selected row; an unselected row
  still drags alone. `dragstart` no longer clears or narrows the match set, so starting a
  drag does not change what is selected.
- **Drop planning reads the resolved selection.** Flags, decks, and tags plan against
  `matchSelection.rows` when a whole-match selection is active and against the current
  page otherwise. Planning still skips cards that already carry the flag, notes already in
  the deck, and notes already carrying the tag.
- **Bulk requests split at 500 ids.** Each drop issues one request per chunk and merges the
  responses into one message and one undo entry. The same cap applies to undo and redo,
  which rebuild their request from the recorded changes and can therefore also exceed 500.
- **A successful drop clears the selection through the existing reload** (`refreshToken`);
  a drop that changes nothing keeps it. A row click still narrows a whole-match selection,
  and the row menu still keeps it.

## Consequences

- Dropping a 5,000-card match set issues up to ten deck/tag requests and up to ten flag
  requests, sequentially, under one busy state. A failure after an earlier chunk leaves
  those changes applied; the panel reports the error and the recorded undo entry covers
  only the chunks that returned.
- The drag payload grows with the selection: at most 5,000 card ids and 5,000 note ids in
  the custom `application/x-fsrs-browse-cards` transfer type, which is the same selection
  the bulk menu actions already carry in state.
- The confirmation threshold is evaluated against the whole planned set, so a large
  whole-match drag asks first under the default deck-drop setting.
- Row click and row menu behavior is unchanged. ADR 0158's drag-narrowing clause is
  superseded.
- Tests: unit coverage for chunked inverse/forward requests and the 500-id split; a
  Playwright case selects 51 matching cards across two pages, drags one row onto a deck,
  confirms the 51-note move, and undoes it.
