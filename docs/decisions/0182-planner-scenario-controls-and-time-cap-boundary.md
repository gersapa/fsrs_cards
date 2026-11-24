---
title: "0182 — Planner scenario controls and the time-cap boundary"
summary: "Expose per-date and total attempt caps, allowed and blackout dates, and align the new-card toggle; review-time caps stay hidden because optimizer ADR-0015/0034 keeps them unsupported in v0."
status: "Accepted"
date: "2026-11-23"
---

# 0182 — Planner scenario controls and the time-cap boundary

- **Status:** Accepted
- **Date:** 2026-11-23
- **Corrected 2026-11-23** after the owner decision recorded in optimizer ADR-0034.
- **Related:** ADR 0175 (plan store and pane), and the optimizer's ADR-0015 (time caps
  unsupported in v0), ADR-0016 (no new cards), ADR-0018 (separate compute budget), and
  ADR-0034 (app time-cap boundary)

## Context

The app's adapter can express per-date attempt caps, a total cap, allowed study dates, and
blackout dates, and the planner form currently sends only the exam time, one daily attempt cap,
the optimizer, and deck ids. The `include_new_cards` flag defaults to true while the adapter
always passes `NewCardPolicy(mode="none")`, so the control is misleading.

An earlier draft of this ADR also exposed `daily_time_cap_seconds` and
`total_time_cap_seconds`. The optimizer's accepted ADR-0015 keeps **review-time budgets
unsupported** in v0, and optimizer ADR-0034 records the owner decision that the app must hide
them: every engine and the simulator fail closed with `UnsupportedCapability`, and there is no
verified duration model or admission rule. The optimizer's separate ADR-0018
`work_unit_budget`/`deadline_seconds` are **evaluation** budgets and must not be presented as
study-time caps.

## Decision

- **Request fields.** `CreateExamPlanSchema` and `CreateExamPlanCommand` add
  `daily_attempt_caps: dict[date, int] | None`. `total_attempt_cap`, `allowed_study_dates`, and
  `blackout_dates` already exist and become first-class planner controls. `daily_attempt_caps`
  wins over `daily_attempt_cap` when supplied.
- **No review-time caps.** Do not add `daily_time_cap_seconds` or `total_time_cap_seconds` to
  the API, command, `ExamPlanRequest`, scenario, planner form, or help. A caller that supplies
  them directly to the optimizer still receives the library's typed `UnsupportedCapability`;
  the app does not convert a time cap into an attempt cap.
- **Compute budget is separate.** The app may later expose the optimizer's
  `work_unit_budget`/`deadline_seconds` as evaluation settings, clearly labeled as optimizer
  compute rather than study time. This slice does not add them.
- **New-card alignment.** The API and pane default `include_new_cards` to `false` and show a
  note that the optimizer does not introduce new cards (optimizer ADR-0016). The adapter keeps
  `NewCardPolicy(mode="none")` regardless.
- **Planner form.** The pane adds controls for the total attempt cap, allowed study dates,
  blackout dates, and the existing preset/card/tag/exclude scope; it sends them through the
  generated client. The plan payload renders the session-level attempt cap and remaining
  budget.
- **No schema or migration.** All fields are request/response JSON.

## Consequences

- Users can express the attempt budgets and date constraints the optimizer actually supports,
  without implying an unsupported time budget.
- The planner never sends a scenario the optimizer would reject, and the UI does not promise a
  study-time cap.
- The planner form becomes the largest UI change in the optimizer program; it needs model
  tests and the exam-planner E2E spec.
- The API contract changes, so OpenAPI and the generated client regenerate in the integration
  window.
