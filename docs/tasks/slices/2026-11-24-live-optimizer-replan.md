---
title: "Live optimizer queue refresh"
summary: "Refresh an active Exam optimized queue in place from a plan built off the session's budget anchor, with opt-in attempt and age triggers and no budget reset."
status: "Delivered"
date: "2026-11-24"
adrs: "0195"
---

# Live optimizer queue refresh

## Objective

Complete optimizer ADR-0014's hybrid cadence app-side: while an explicit optimizer session
runs, periodically build a fresh rolling plan and adopt its order in place. The session id,
budget window, and cumulative attempt count stay fixed.

## Changes

- `ExamPlanService.build_live_replan` computes from the session's **budget anchor**, not the
  latest queue plan, because a chained request keeps the original daily cap and only counts
  reviews since the previous plan. The new row supersedes the current chain tip with a strict
  compare-and-set (`ExamPlanSuperseded`).
- `SessionService.replan_optimizer_session` guards the budget, day, mode, and expected queue
  revision, then reconciles pending items under a session row lock. A new pure helper
  (`queue_reconcile.py`) reuses planned rows, deletes dropped planned rows, never resurrects
  skipped or reviewed cards, protects the first planned card, and renumbers ordinals in two
  phases. New repository primitives: `set_ordinals`, `delete_planned`.
- `POST /v1/sessions/{id}/optimizer-replan` returns a typed `replanned`/`unchanged` outcome.
  Budget fields expose `queue_plan_id`, `queue_plan_created_at`, `queue_revision`, and
  `attempts_since_replan`.
- The review commit hook takes the session row `FOR UPDATE` for optimizer sessions before
  writing the budget mirror.
- Workbench: profile-local `optimizerLiveReplanPreference` (default off, interval 10), pure
  trigger helpers, an always-mounted controller, `session.queueReplanned`, a paused-card-safe
  Review reload, a Study Mode header refresh, and a Settings section.
- Documentation: ADR 0195, architecture and help updates.

## Not in this slice

- No optimizer-library change and no background worker.
- No budget-window reset or extra attempts; no cross-day replanning.
- No skipped-card resurrection or reviewed-item deletion.
- No fix for the pre-existing manual chained-replan cap over-allocation; the live path avoids
  it by building from the anchor.

## Verification

- `uv run pytest tests/unit/sessions/test_queue_reconcile.py` and
  `tests/integration/sessions/test_optimizer_live_replan.py` pass.
- `tests/integration/sessions/test_supersede_cas.py` covers the strict plan compare-and-set.
- The existing session and exam-planning suites pass.
- `uv run ruff check .` and `uv run mypy src` pass.
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`, `pnpm client:test`
  pass.
- Targeted Vitest for the trigger helpers and preference passes; the
  `optimizer-live-replan` Playwright spec passes.
- Full `pnpm ci:backend` passes: 1350 passed, 7 skipped; `ruff` and `mypy` clean.
  Full `pnpm ci:frontend` passes.
- `pnpm docs:generate` and the documentation, ownership, and architecture tests pass.
