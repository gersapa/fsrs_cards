---
title: "Planner scenario controls"
summary: "Expose per-date and total attempt caps, allowed and blackout dates, and new-card alignment; keep review-time caps hidden per optimizer ADR-0034."
status: "Delivered"
date: "2026-11-23"
adrs: "0182"
---

# Planner scenario controls

## Objective

Let the planner express the attempt budgets and date constraints the optimizer supports,
without implying a study-time budget the optimizer does not support.

## Changes

- `CreateExamPlanSchema`, `CreateExamPlanCommand`, `ExamPlanRequest`, and
  `build_exam_scenario` accept `daily_attempt_caps`; the per-date map wins over the scalar
  daily cap. Replan preserves the map through the request payload.
- The planner form adds total attempt cap, allowed study dates, blackout dates, and
  preset/tag/card/exclude scope; the deck selector stays.
- `include_new_cards` defaults to `false` in the API and pane, and the help states that the
  optimizer never introduces new cards; the adapter always passes
  `NewCardPolicy(mode="none")`.
- **Review-time caps stay hidden.** After the owner decision in optimizer ADR-0034
  (ADR-0015), `daily_time_cap_seconds` and `total_time_cap_seconds` are absent from the API,
  command, request, scenario, form, and help. The optimizer's compute budget is not
  relabeled as study time.
- Tests cover the schema/command defaults, the scenario mapping and precedence, replan
  persistence, negative-cap rejection, the planner model, and the E2E controls.

## Not in this slice

- No per-date-cap form control; the API accepts the map and the pane exposes the scalar
  daily and total caps.
- No review-time admission model or time-cap UI (optimizer ADR-0015 defers it).
- No schema or migration change.

## Verification

- `tests/integration/exam_planning` and architecture tests pass (41); ruff and mypy clean.
- Targeted Vitest (11) and the exam-planner Playwright spec pass.
- Full `pnpm ci:backend` 1296 passed / 7 skipped; `pnpm ci:frontend` passes.
