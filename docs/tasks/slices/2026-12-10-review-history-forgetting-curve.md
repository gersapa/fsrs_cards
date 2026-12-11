---
title: "Review history forgetting curve"
summary: "Adds a collapsed forgetting curve below the Review history table, sampled by fsrs_core, with first/last range modes and a difficulty hover readout."
status: "Delivered"
date: "2026-12-10"
adrs: "0254"
schema: ""
---

# Review history forgetting curve

## Objective

Show how recall moved between a card's repetitions and how it will move before the next
one, below the repetition table in the shared Review history dialog. The graph mirrors
Anki's native Card Info curve but is collapsed by default, offers both "first N days" and
"last N days" range meanings, and includes difficulty in the hover readout. It is read-only
analysis and never reimplements FSRS.

## Decisions

- A dedicated endpoint samples the curve through `fsrs_core`; the app and browser contain
  no FSRS math.
- Each review is a segment. A closed interval uses the next log's historical decay (matching
  the table's `Ret`); the open tail uses the current preset decay (matching the Next row).
- Ranges are first 7/30/365 days since the first review or the last 7/30/365 days ending now;
  All time is shared. The frontend adapts the initial range to the card's age.
- The forecast ends at the due date plus one scheduled interval (1-day floor, 365-day cap);
  an overdue card starts at today. A due marker makes the schedule explicit.
- The tooltip reports Date, Elapsed, Retrievability, Stability, and Difficulty. R is at the
  hovered instant; S/D come from the last completed review. The table's `Ret` is the
  pre-grading value.
- The disclosure starts collapsed when the profile has no saved choice; opening or closing
  it is remembered per profile. The response is capped at about 1200 points and 300 review
  markers with a `truncated` flag.

## Implementation

- `modules/reviews/history_decay.py` factors the preset-version decay helpers and a
  per-log resolver out of `service.py`; `history_bundle` and the curve share it.
- `modules/reviews/forgetting_curve.py` builds segments, windows, samples, review markers,
  and the forecast; `models.py` and `schemas.py` add the read models and HTTP schemas;
  `api.py` exposes `GET /v1/cards/{card_id}/forgetting-curve`.
- `ReviewSubmissionService.forgetting_curve` loads the full log, presets, and optimize
  history in one content unit of work and uses `self._clock.now_utc()`.
- `apps/workbench/src/shell/forgettingCurve.ts` is the pure display model (adaptive range,
  labels, geometry, ticks, nearest point, tooltip text).
- `apps/workbench/src/charts/ForgettingCurveChart.tsx` renders the SVG gradient, target and
  due lines, runs, spikes, and HTML tooltip.
- `ReviewHistoryDialog` adds the `<details>` section (state remembered through
  `profileStorage`), range/mode chips, lazy fetch with an abort controller, and a
  per-`mode:range` cache.
- `packages/api-client` exposes `getCardForgettingCurve` from the regenerated schema.

## Verification

- `uv run pytest tests/unit/reviews/test_forgetting_curve.py -q` — 6 passed.
- `uv run pytest tests/integration/reviews/test_card_forgetting_curve.py -q` — 5 passed.
- Existing `test_card_history.py`, `test_card_context.py`, and `tests/unit/reviews` — passed.
- `uv run ruff check .` and `uv run mypy src` — passed.
- `pnpm openapi:export`, `uv run pytest tests/test_openapi_snapshot.py -q` — passed.
- `pnpm client:generate`, `pnpm client:typecheck`, `pnpm client:test` — 68 passed.
- `pnpm workbench:typecheck`, `pnpm workbench:test` — 188 files, 1670 tests passed.
- `pnpm workbench:build` — passed.
- `pnpm --filter @fsrs-cards/workbench exec playwright test review-history.spec.ts` — 7
  passed, including the new collapsed/expand/hover test.
- `uv run pytest tests/architecture/test_documentation.py -q` — passed after
  `pnpm docs:generate`.

## Deferred

Keyboard navigation of the hover points, a curve in the note editor's Card info dialog,
and a user control for the number of forecast intervals. The Revision Scheduler remains a
placeholder.
