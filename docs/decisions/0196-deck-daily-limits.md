---
title: "0196 — Per-deck daily limits and today-only overrides"
summary: "Daily limits resolve per immediate deck (today-only, deck override, preset), the deck options panel saves each scope separately, and claims enforce the deck limit without changing fsrs-full."
status: "Accepted"
date: "2026-11-24"
---

# 0196 — Per-deck daily limits and today-only overrides

- **Status:** Accepted
- **Date:** 2026-11-24
- **Related:** ADR 0018 (daily-limit accounting), ADR 0011 (import/export scope),
  0105/0115/0116/0117/0118 (library safety and archives).

## Context

Daily limits lived only on presets. The planner and the submit-time claim counted
review logs by `preset_id`, so two decks sharing a preset shared one daily
allowance. Deck Options showed **Preset / This deck / Today only** tabs, but the
latter two were disabled placeholders, and one dialog-level Save applied preset,
deck retention, and deck priority together. Anki's model is per-deck, with a
persistent deck override and a one-day override.

A card's `preset_id` can also differ from its deck's `preset_id`: changing a
deck's preset updates the deck row, while only moving a note retargets its cards.
Daily limits are a deck option, so the fallback must come from the deck's preset,
not the card's.

## Decision

- **Limits are per immediate deck.** Each deck using a preset gets its own
  allowance. A subdeck uses its own limit; a parent override covers only cards
  directly in the parent. There is no limit inheritance down the tree.
- **Precedence per field:** today-only → persistent deck override → the deck's
  preset limit. Blank means inherit. `decks.new_per_day` and
  `decks.reviews_per_day` hold persistent overrides (NULL = inherit).
- **Today-only rows** live in `deck_daily_limits_today`, keyed by
  `(user_id, deck_id, study_day)` with nullable new/review values. They are
  resolved against the stored `study_day`, ignored after the day advances, and
  deliberately excluded from library archives.
- **Planning** caps each deck's candidate pool by its remaining budget, with
  learning cards uncapped. Filtered and ahead reviews keep the ADR 0018 bypass.
  The session `new_limit`/`review_limit` overrides are one total across the plan,
  not once per deck. Weighted sessions pre-cap each deck's pool and keep the
  allocator's preset-keyed API.
- **Claims** receive the card's deck scope and effective limits. The adapter
  counts that deck's stored-day logs (excluding ahead/filtered) and raises
  `DailyLimitExceeded` with the deck/today limit, so the 409 reports the
  effective value. The sibling scheduler is unchanged; this is an app-side
  extension of the existing claim implementation.
- **Saving is split:** the top action is **Save preset** (preset values only);
  **Save deck settings** in the Daily Limits card persists the deck limits, deck
  retention override, and deck priority; **Save today's limits** persists or
  clears the today row.
- **Statistics** sum every deck's persistent effective limit instead of
  de-duplicating shared presets. Library archives carry the persistent overrides
  and the previously omitted `priority_weight`; `LIBRARY_SCHEMA_VERSION` becomes
  10. Today rows never travel.
- Deck and Today badge counts stay raw totals; limit-aware badges are a
  follow-up.
- Per-deck usage counts join the current card → definition → note mapping because
  `review_logs` has no `deck_id`. A card moved between decks mid-day therefore
  re-attributes that day's logs to its new deck; a historical `deck_id` snapshot
  is a follow-up.

## Consequences

- Schema version 53; migration `0055_deck_daily_limits`.
- Per-deck planning and claims change the effective allowance for decks that
  share a preset (now additive) and for cards whose preset differs from their
  deck's preset (now the deck's preset wins for limits).
- The adapter's claim now has a deck mode keyed by the deck id; the preset mode
  remains the fallback for a missing card mapping or a study-day mismatch.
- Tests must cover per-deck preset allowances, deck and today overrides, parent
  and subdeck behavior, one-total session overrides, claims, statistics, and the
  library round trip.
