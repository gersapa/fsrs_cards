---
title: "0090 — Configurable Fast Add suggestion caps and minimum similarity"
summary: "Tags: maximum 4–10 (default 7), minimum similarity 20–100% (default 30%). ; Decks: maximum 2–8 (default 4), minimum similarity 20–100% (default 30%). ; Up to…"
status: "Accepted"
date: "2026-11-06"
---

# 0090 — Configurable Fast Add suggestion caps and minimum similarity

- **Status:** Accepted
- **Date:** 2026-11-06
- **Amends:** ADR 0075 (local semantic suggestions in Fast Add), ADR 0088
  (suggestion neighbourhood and diagnostics)
- **Related:** ADR 0061 (local semantic retrieval), ADR 0082 (quick note types),
  `docs/architecture/workbench.md`, `docs/architecture/database.md`.

## Context

Fast Add's suggestion output was fixed at 7 tags, 3 decks, a 20% absolute similarity
floor, and a hidden 75%-of-best relative floor. The user wants per-user program settings
instead:

- Tags: maximum 4–10 (default 7), minimum similarity 20–100% (default 30%).
- Decks: maximum 2–8 (default 4), minimum similarity 20–100% (default 30%).
- Up to 100 neighbour notes are considered; only the configured maximum is shown.

“Minimum similarity” is the **absolute cosine similarity** between the draft and a
neighbour (the user chose this). A note below it does not vote. The support/share rules
remain: a tag needs support ≥ 2 (or 1 in a very small retained set); a deck needs support
≥ 2. The former 50%-of-weight deck dominance gate is removed so the configured number of
deck candidates can actually be shown; each still needs two supporting neighbours.

The deck hint remains advisory and mouse-only. It never changes the selected deck because
the deck determines the preset and scheduling context.

## Decision

- Store the settings in an app-owned `suggestion_settings` table (migration `0033`,
  schema 31), one row per user with `max_tags`, `tag_min_similarity`, `max_decks`,
  `deck_min_similarity`. Missing rows use service defaults. The values are saved in the
  same version-gated `PATCH /v1/settings` transaction as retention options and rating
  keys, and are not exported/imported with the library.
- `GET/PATCH /v1/settings` gains a nested `suggestions` object; a PATCH may send any
  subset, and omitted fields keep their stored/default values. Similarities are stored and
  sent as fractions 0.20–1.00; the Settings panel shows whole percentages.
- `RetrievalService.suggest` reads the user's effective settings and passes the four
  values into `aggregate_suggestions`. The neighbour window is still up to 100 and the
  request contract is unchanged.
- Aggregation computes separate weighted neighbourhoods for tags and decks (different
  absolute minima and totals), so a high tag floor cannot suppress decks and vice versa.
  It returns at most the configured (hard-capped) tags/decks.
- The Fast Add dialog renders every returned tag chip and every returned deck hint; the
  deck `Use` actions remain mouse-only and never auto-apply.

## Consequences

- Schema 31 and migration `0033_suggestion_settings`; OpenAPI snapshot/client regeneration.
- Removing the relative floor broadens the vote; the absolute minimum, support rules, and
  caps bound it. Weak neighbours can lower a deck's share, but the share gate is gone so a
  deck can still appear when it has two supporters.
- Suggestion-only saves increment `user_settings.version`, like retention/rating-key
  saves; concurrent Settings saves return the existing 409.
- Up to 100 index documents are read per debounced suggestion. Ranking is already O(N),
  the hook is single-flight, and the response stays compact.
- No `fsrs_core` change: its `UserSettings` and `user_settings` table are untouched.
