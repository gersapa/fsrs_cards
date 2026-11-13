---
title: "0075 — Local semantic suggestions in Fast Add"
summary: "Fast Add captures a question quickly, but tags and the deck are still manual decisions. The local retrieval index already stores one L2-normalized vector per…"
status: "Accepted"
date: "2026-11-05"
---

# 0075 — Local semantic suggestions in Fast Add

- **Status:** Accepted
- **Date:** 2026-11-05
- **Related:** ADR 0061 (local semantic retrieval), ADR 0070 (multilingual embedding
  model), ADR 0072 (Browse semantic mode), ADR 0073 (Fast Add),
  `docs/architecture/assistant.md`.

## Context

Fast Add captures a question quickly, but tags and the deck are still manual decisions.
The local retrieval index already stores one L2-normalized vector per note and ranks
similar notes on-device. A new note can therefore borrow the tags and deck of its
nearest indexed neighbours without sending text to a provider.

Ranking is O(N): measured at roughly 0.35 s p50 for 10,000 notes and 1.8 s at 50,000,
excluding model inference. That is too slow for per-keystroke inference but fine for a
debounced suggestion that never blocks saving.

## Decision

- Add a read-only `POST /v1/retrieval/suggest` endpoint. It accepts
  `{note_type, fields, limit}` (no tags), composes the draft with the same document
  format as the index (`<note type>`, `Field: value`, `tags:`), embeds once, ranks the
  user's vectors, and aggregates the nearest neighbours.
- Aggregation is score-weighted and deterministic: drop hits below
  `max(0.20, top × 0.75)`; weight each remaining hit `(score − floor) / (top − floor)`;
  require tag support ≥ 2 (or ≥ 1 when at most three neighbours remain); require deck
  support ≥ 2 and a weighted share ≥ 0.5. Return at most five tags and three decks, plus
  `indexed`, `total`, and `coverage`. The response contains no note IDs, field text, or
  snippets.
- The endpoint is read-only: no note, vector, or index write. A missing model returns
  `503 retrieval_unavailable`; a short draft (< 8 characters of field text) or an empty
  index returns empty suggestions with counts.
- The Fast Add dialog requests suggestions after a 650 ms idle debounce, one in-flight
  request at a time, latest-draft coalescing, and a stale-response guard. It never
  delays Save. Suggestions are hidden when `indexed < 5` or `coverage < 0.5` and when
  the model is unavailable (cached for the session).
- While the Tags field is untouched, suggested tags render as soft chips labelled
  “Suggested tags (included)” and are added on save; `×` or Backspace removes one. Once
  the user types a tag, the remaining suggestions become dashed “click to add” chips and
  are no longer auto-included.
- A suggested deck appears as a muted “Similar notes use Parent::Child” line with a
  mouse-only **Use** action. It never changes the selected deck automatically, so
  scheduling context is not silently redirected.
- Everything runs in the local API process; no note text reaches an LLM provider and no
  assistant consent applies.

## Consequences

- `docs/contracts/openapi.v1.json` and the generated client change; no schema migration
  is needed.
- Suggestions only use notes that have been explicitly indexed. New and edited notes are
  stale until the user runs `POST /v1/retrieval/index`; the UI suppresses suggestions on
  a thin or partial index instead of guessing.
- Brute-force ranking remains a known limit. An in-process vector cache, ANN/FTS
  prefilter, or index-on-save is deferred until measured latency requires it.
- The same endpoint can later serve the full note editor or other capture surfaces
  without a new contract.
