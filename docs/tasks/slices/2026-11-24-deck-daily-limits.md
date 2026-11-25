---
title: "Per-deck daily limits"
summary: "Activate the Deck Options This deck and Today only daily-limit tabs, resolve limits per immediate deck with today/deck/preset precedence, split the save actions, and enforce the deck limit at submit."
status: "Delivered"
date: "2026-11-24"
adrs: "0196"
---

# Per-deck daily limits

## Objective

Make **This deck** and **Today only** real Daily Limits scopes in Deck Options.
Daily amounts belong to each deck: a persistent per-deck override, a one-day cap
for the stored study day, and the deck's preset as the fallback. The panel saves
each scope separately instead of one dialog-level Save applying deck and
today-only edits.

## Changes

- Schema 53 / migration `0055_deck_daily_limits`: nullable
  `decks.new_per_day`/`reviews_per_day`, the `deck_daily_limits_today` table, and
  the `review_logs (user_id, study_day, state_before)` index.
- `ContentService` resolves limits per immediate deck (`today > deck > preset`)
  and exposes the today-row GET/PUT/DELETE API. `DeckOut` carries the persistent
  overrides.
- Normal, stream, and weighted planning cap each deck's candidate pool; learning
  stays uncapped; filtered/ahead keep the ADR 0018 bypass; session overrides are
  one total.
- Submit claims carry the card's deck scope and effective limits. The adapter
  counts per deck and raises `DailyLimitExceeded` with the effective limit.
- The Deck Options panel enables all three tabs, adds inline **Save deck
  settings** / **Save today's limits**, relabels the top action **Save preset**,
  and moves deck retention/priority under the deck save.
- Library archives carry the persistent overrides and `priority_weight`
  (`LIBRARY_SCHEMA_VERSION` 10); today rows are not exported. Statistics sum each
  deck's persistent capacity.

## Verification

- Backend: resolver, content API/service, planning, weighted, claims, statistics,
  library round-trip, migration round-trip, ruff, mypy.
- Workbench: typecheck, Vitest helper tests, build.
- E2E: `notes-authoring.spec.ts` selector and the new
  `deck-daily-limits.spec.ts`.
- Contract: OpenAPI export, client generation/typecheck/test.
- Docs: `pnpm docs:generate`, `pnpm docs:check`, documentation test.
