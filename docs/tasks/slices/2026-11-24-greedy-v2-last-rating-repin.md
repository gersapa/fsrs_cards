---
title: "Greedy v2 grade model and last_rating snapshot"
summary: "Pass the selected grade model to both engines, populate learning cards' latest rating, remove the greedy-ignores-personalization warning, and pin the optimizer at the greedy_v2 release."
status: "Delivered"
date: "2026-11-24"
adrs: "0193"
---

# Greedy v2 grade model and last_rating snapshot

## Objective

Adopt the optimizer's `greedy_v2` release: greedy now ranks by expected gain
over the resolved grade model, so the app passes the model to both engines and
supplies the optional learning-card `last_rating` the engine expects.

## Changes

- `optimize_for_user` passes the resolved model to `optimize_schedule` for both
  `greedy` and `monte_carlo`; the `personalized_model_greedy_no_effect` warning
  and its `dataclasses.replace` path are removed.
- `build_memory_snapshot` reads the latest `review_logs.rating` for LEARNING and
  RELEARNING cards with a portable window query in canonical review-log order,
  sets `CardMemoryState.last_rating`, and includes the ratings in the snapshot
  fingerprint. NEW and REVIEW cards remain `None`.
- The optimizer pin moves to `cd52c05` (0.2.0, `greedy_v2`) after the scoped
  gates pass.
- Tests: the old greedy-warning assertion now asserts its absence, and a new
  integration test reviews a new card Again and checks the snapshot carries
  `last_rating=AGAIN` while the card is LEARNING.

## Not in this slice

- No attempt to reproduce historical `greedy_v1` plans or run ids; the engine
  change is accepted as a new result.
- No required `last_rating` schema bump; omission remains compatible.
- No scheduling or review-path change; plans remain advisory and read-only.

## Verification

- `cd apps/api && uv run pytest tests/unit/exam_optimizer
  tests/integration/exam_planning tests/integration/exam_compare -q` passes.
- `uv run ruff check .` and `uv run mypy src` pass.
- Full `pnpm ci:backend` and `pnpm ci:frontend` run after the change; targeted
  Playwright planner/comparison/grade-model specs pass.
- `pnpm docs:generate` and `pnpm docs:check` pass.
