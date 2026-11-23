---
title: "0182 — Planner scenario controls and time budgets"
summary: "Expose the optimizer scenario fields the API already supports — per-date caps, total cap, allowed/blackout dates, time caps — and align the new-card toggle with the no-new-cards policy."
status: "Accepted"
date: "2026-11-23"
---

# 0182 — Planner scenario controls and time budgets

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0175 (plan store and pane), and the optimizer's ADR-0015 (time caps),
  ADR-0016 (no new cards), ADR-0018 (work-unit budget plus time guard)

## Context

The optimizer's `ExamScenario` accepts `daily_attempt_caps`, `daily_time_cap_seconds`, and
`total_time_cap_seconds`, and the app's adapter already builds the scenario. The API schema
does not expose the per-date or time caps, and the workbench planner form sends only the exam
time, daily attempt cap, optimizer, and deck ids. The `include_new_cards` flag defaults to
true while the adapter always passes `NewCardPolicy(mode="none")`, so the control is
misleading.

## Decision

- **Request fields.** `CreateExamPlanSchema` and `CreateExamPlanCommand` gain
  `daily_attempt_caps: dict[date, int] | None`, `daily_time_cap_seconds: int | None`, and
  `total_time_cap_seconds: int | None`. `daily_attempt_caps` wins over
  `daily_attempt_cap` when supplied, matching the adapter's existing rule.
- **Adapter pass-through.** `ExamPlanRequest` and `build_exam_scenario` pass the per-date map
  and both time caps into `ExamScenario`. No new optimizer call or route is needed.
- **New-card alignment.** The API and pane default `include_new_cards` to `false` and show a
  note that the optimizer does not introduce new cards (optimizer ADR-0016). The field remains
  for scope compatibility; the adapter keeps `NewCardPolicy(mode="none")` regardless. A plan
  never schedules a NEW card.
- **Planner form.** The pane adds total attempt cap, allowed study dates, blackout dates,
  daily/total time caps, and the existing preset/card/tag/exclude scope controls. It sends the
  fields through the generated client. The plan payload renders the session-level cap and
  whatever time/attempt budget the result provides; the comparison surface (ADR 0183) is where
  full time/work-unit allowed-vs-used is shown.
- **No schema or migration.** All fields are request/response JSON.

## Consequences

- Users can express the budgets the optimizer actually supports, including blackout days and
  a time guard, without direct API calls.
- The new-card control stops implying an ability the optimizer does not have.
- The planner form becomes the largest UI change in the optimizer program; it needs model
  tests and the exam-planner E2E spec.
- The API contract changes, so OpenAPI and the generated client regenerate in the integration
  window.
