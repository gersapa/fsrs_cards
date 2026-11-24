---
title: "Optimizer cadence, day rollover, and session budget"
summary: "Refresh a stale or empty plan once on start, roll an expired optimizer session into today's plan, and show the attempt budget and next planned cards."
status: "Delivered"
date: "2026-11-23"
adrs: "0181"
---

# Optimizer cadence, day rollover, and session budget

## Objective

Make the explicit optimizer session a daily workflow: one automatic refresh on start, a
clean rollover when the study day changes, and visible attempt budget and queue.

## Changes

- `SessionSummaryOut` gains typed `optimizer_budget` (`plan_id`, `study_day`, `attempt_cap`,
  `attempts_used`, `remaining`) for optimizer sessions only; non-optimizer sessions return
  `null`.
- The review commit hook persists the counted `attempts_used` into the active optimizer
  session's `settings_json['optimizer']` in the same transaction, so the header counts down.
  Cap enforcement is unchanged and remains the only hard limit.
- Study Mode performs at most one rolling replan when the latest plan is stale, has no action
  for today, or is out of budget, then starts `optimizer: true`; a failed refresh falls back
  with a typed reason. A second start after a study-day change ends the session with
  `optimizer_rollover` and starts the new day's plan.
- The Study Mode header shows used/allowed/remaining and the next planned cards through the
  shell `SessionBudget` component. A review that hits the day boundary emits a status hint to
  reopen Exam optimized.
- Tests cover the typed budget, attempts tracking, end/restart rollover, the refresh
  decision, and the Study Mode E2E flow.

## Not in this slice

- No background replanning while reviewing.
- No mid-review automatic session restart beyond the status hint; reopening Exam optimized
  performs the rollover.
- No schema or migration change; `ended_reason` is existing free text.

## Verification

- `tests/integration/sessions` and architecture tests pass; ruff and mypy are clean.
- Targeted Vitest (4) and the Study Mode Playwright spec (2) pass.
- Full `pnpm ci:backend` 1296 passed / 7 skipped; `pnpm ci:frontend` passes.
