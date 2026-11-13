---
title: "0088 — Suggestion neighbourhood, seven tags, and the advisory deck hint"
summary: "Fast Add's tag chips seemed to disappear. The endpoint and contract were intact, but the client asked for only 12 neighbours and the backend aggregated tag…"
status: "Accepted"
date: "2026-11-06"
---

# 0088 — Suggestion neighbourhood, seven tags, and the advisory deck hint

- **Status:** Accepted
- **Date:** 2026-11-06
- **Amends:** ADR 0075 (local semantic suggestions in Fast Add)
- **Related:** ADR 0061 (local semantic retrieval), ADR 0082 (quick note types),
  `docs/architecture/workbench.md`.

## Context

Fast Add's tag chips seemed to disappear. The endpoint and contract were intact, but the
client asked for only 12 neighbours and the backend aggregated tag support over exactly
those 12. In real libraries the tagged neighbours can rank just below that window,
especially for Cloze drafts; the same draft returned no tags at 12 and returned four tags
at 30. The dialog also hid every reason for missing chips: a thin or stale index, a missing
model, a 404 from an older packaged backend, or any other error simply cleared the tags.

The deck suggestion was questioned as something that “has no way to land”. It is
inherently advisory: it never changes the selected deck because the deck determines the
note's preset and scheduling context. But showing where similar notes already live remains
useful when capturing from a neutral context, and one click can accept it.

## Decision

- The suggestion client considers up to **100 neighbours**, the API ceiling, and sends that
  limit explicitly. The backend's suggest limit default and maximum become 100, and the
  service clamps the ranked window to the same value.
- The response returns at most **7 tags** (was 5) and still at most 3 decks. The relative
  similarity floor, support ≥ 2, and weighted ordering are unchanged, so a wider window
  does not flood the strip.
- The deck hint remains: it requires at least two supporting neighbours and ≥ 50% of the
  weighted share, shows at most three candidates, and is applied only by the mouse-only
  **Use** action. It stays outside the Tab flow and never redirects a capture silently.
- When suggestions are suppressed (fewer than five indexed notes or below 50% coverage),
  the model is unavailable, or the request fails, the dialog shows one muted diagnostic
  line. It never blocks typing or Save.
- Clearing the Tags input resets the “user has typed tags” state, so suggestions return to
  included chips instead of staying in opt-in mode for the rest of the draft.

## Consequences

- `RetrievalSuggestSchema.limit` changes from 12/30 (default/max) to 100/100; the OpenAPI
  snapshot and generated client are regenerated. No schema migration and no new route.
- A suggestion request can load up to 100 index documents instead of 12. Ranking is
  already O(N), the hook keeps one request in flight, and the response stays small; a
  compact tag/deck projection remains the optimization if measured latency requires it.
- The chips and deck hint remain read-only; no note, deck, tag, index, or scheduling state
  is written.

## Alternatives considered

- Keeping the 12-neighbour window and lowering the tag support threshold would surface
  weaker tags and more false positives; widening the window is the direct fix.
- Auto-applying the suggested deck was rejected: deck changes alter the preset and
  scheduling context, and the user must accept them deliberately.
- Silently hiding a thin index was rejected after this report; one muted line explains the
  state without adding a picker or blocking capture.
