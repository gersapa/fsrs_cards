---
title: "Review stats sidebar"
summary: "Replaces the Review Preview/Card history aside with Memory, Next, and Repetitions plus remembered Performance and Card collapsibles, fed by per-card aggregates in the review context."
status: "Delivered"
date: "2026-12-09"
adrs: "0249"
schema: ""
---

# Review stats sidebar

## Objective

Make the Review panel's always-on Stats rail a per-card dashboard. Memory, Next,
and Repetitions stay visible; Performance and Card collapse and remember their
state. Repetition history stays in the shell-owned Review history dialog, which
will gain created/edited and first/last review facts later.

## Decisions

- The rail shows Memory (retrievability, stability, difficulty, desired
  retention), Next (due, interval), Repetitions (reviews, lapses, reps,
  postponed), Performance (correct rate and measured times), and Card (note type,
  card type, deck, preset, sort field, IDs).
- Reviews count review-state attempts only; learning and relearning attempts are
  reps, not reviews. A lapse is an Again in the review state and is both a review
  and an incorrect review.
- Postponed is the all-time count of explicit postponement schedule changes.
- Timing covers every measured attempt; a measured 0 is real and a missing
  duration is an em dash.
- The review card context gains a `stats` object computed in the same full-history
  scan `history_rows` already performs. No new table, projection, or migration.
- Retrievability is refreshed when the rail opens.
- The history list is removed from the rail; `ReviewHistoryDialog` is unchanged.

## Implementation

- `modules/reviews/schemas.py` adds `CardStatsOut` and `CardContextOut.stats`;
  `modules/reviews/models.py` adds `CardStats` and `CardHistoryBundle`;
  `service.py` adds `history_bundle` and the pure `_card_stats` pass;
  `api.py` fills the context from one bundle read.
- `panels/review/reviewStats.ts` holds the pure display model and formatting;
  `ReviewStatsSidebar.tsx` and its CSS module render the five sections and persist
  the two disclosures through `profileStorage()`.
- `ReviewPanel.tsx` stores the context stats, refreshes the context when Stats
  opens, and renders the extracted sidebar inside the existing 260px aside.
- Deck labels use the already-loaded decks; preset and note-type labels load
  lazily when Card first opens.
- `e2e/session-review.spec.ts` now asserts the new sections and collapsibles.

## Verification

- `apps/api/tests/integration/reviews/test_card_context.py` (3 passed) and
  `apps/api/tests/integration/reviews/test_card_history.py` (5 passed);
  `apps/api/tests/unit/reviews/test_card_stats.py` (3 passed).
- `uv run ruff check .` and `uv run mypy src` pass.
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`, and
  `pnpm client:test` (68 passed).
- `pnpm workbench:typecheck`, `pnpm workbench:test` (182 files, 1583 tests), and
  `pnpm workbench:build` pass.
- `pnpm workbench:e2e -- e2e/session-review.spec.ts` (6 passed).

## Deferred

A tabbed or floating stats window, copy controls for the IDs, and any live
ticking of retrievability while the rail stays open. The Review history
dialog's own timeline additions are a separate workstream.
