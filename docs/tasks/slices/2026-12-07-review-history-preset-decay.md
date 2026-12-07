---
title: "Review history uses each log's preset decay"
summary: "Historical retrievability resolves the FSRS decay from the preset version recorded on each review; the stale handoff test path and the Next interval wording are fixed too."
status: "Delivered"
date: "2026-12-07"
adrs: "—"
---

# Review history uses each log's preset decay

## Objective

A history row's **Ret** is the retrievability just before that answer, so it must use the
FSRS weights in effect when the review happened. The dialog used the current preset's
decay for every row, so a later optimization silently rewrote the estimate for older rows.
The row now resolves the decay from the preset version recorded on its log.

## Changes

- **Optimization history:** `PresetOptimizationRepository.list_for_preset` (port and SQL
  repository) returns a preset's optimization records oldest first, including the 21
  weights before and after each optimization.
- **Decay resolution:** `_decay_for_history_version` resolves w20 from the log's
  `preset_version` through that chain. Preset edits such as a retention change bump the
  version without changing the weights; the current weights apply at and after the current
  version, and older logs use the weights recorded for their version. `history_rows` passes
  the per-log decay to the retrievability engine.
- **Verification fixes:** the UWorld handoff test now points at
  `docs/archive/2026-11-24-fszc-v3-webscrapbook.md` after the archive move; the **Next**
  row's **Int** wording no longer calls the fuzzed scheduled interval "ideal".
- No database, migration, API contract, or write-path change.

## Compatibility

The change is read-only and internal. Ret values change only for rows written under a
different set of FSRS weights; presets with no optimization records keep the previous
behavior. Manual weight changes made outside an optimization record have no history to
resolve, so those rows fall back to the current weights.

## Verification

- `tests/integration/reviews/test_card_history.py` covers the previous-interval semantics,
  the reset dash, and a seeded optimization that proves an older row uses the old decay
  while a newer row uses the new one.
- `tests/integration/transfer/test_importance_formats.py::test_uworld_v3_handoff_note_exists`
  passes with the archived path.
- `uv run ruff check .`, `uv run mypy src`, `pnpm docs:check`, and
  `tests/architecture/test_documentation.py` pass.
- The frozen desktop backend was rebuilt and `pnpm desktop:smoke` passes (schema 64).
- The full Playwright suite (`pnpm workbench:e2e`) is run as the integration check.

## Follow-ups

None for the review history. Manual weight edits made outside the optimizer remain
unrecorded; if that path becomes supported, it should write an optimization record too.
