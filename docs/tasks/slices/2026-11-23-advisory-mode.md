---
title: "Advisory exam-plan mode"
summary: "Show a re-validated next card and budget in the plan read; normal queue, submission path, one-active-card rule, and preset limits stay unchanged."
status: "Delivered"
date: "2026-11-23"
adrs: "0178"
schema: "49"
---

# Advisory exam-plan mode

## Objective

Implement the first user-visible optimizer mode: an advisory next-card recommendation with an
app-owned, derived ledger, without changing the review path or queue.

## Changes

- `GET /v1/exam-plans/latest` and `GET /v1/exam-plans/{id}` now return:
  - `next_action` — first eligible, incomplete action in today's plan order;
  - `budget` — today's attempts used, plan cap, remaining, completed reviews;
  - `advisory_reason` — why no action is shown (stale, budget exhausted, no plan today, done,
    snapshot unavailable).
- The ledger, completed card ids, and eligibility are derived from current snapshot cards and
  `review_logs` since plan creation. No new table, route, session kind, or review-path change.
- The Exam planner pane shows **Next recommended** and today's budget; stale/budget-exhausted
  states fall back to the normal queue with a clear message.
- Unit tests cover action selection; API tests cover the new response fields.

## Not in this slice

- No queue reorder, plan-aware Study Mode, authoritative all-attempt optimizer session, or
  automatic replan. Option 2 and automatic cadence remain later slices.
- The recommendation shows the card id, not the card content.

## Verification

- `pnpm ci:backend`: ruff and mypy clean; **1253 passed, 7 skipped**.
- `pnpm ci:frontend`: passed; exam-planner E2E passed.
- Advisory unit tests (action selection) and API response-field tests passed.
- Docs/help/ownership/import gates passed; desktop smoke at schema 49.
