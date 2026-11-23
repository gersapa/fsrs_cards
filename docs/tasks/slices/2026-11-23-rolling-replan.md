---
title: "Manual rolling replan from real reviews"
summary: "Build a ProgressLedger from review logs and expose an explicit rolling-replan endpoint and pane action; completed reviews are never replayed, and the plan stays advisory."
status: "Delivered"
date: "2026-11-23"
adrs: "0176"
schema: "49"
---

# Manual rolling replan from real reviews

## Objective

Use the optimizer's SLICE-10 rolling replan with the app's actual review history, without
automatic replanning, queue changes, or live budget authority.

## Changes

- Added the read-only `ProgressLedger` builder from `review_logs` since the plan's creation:
  completed review IDs, attempts and seconds by study day, new-card first reviews, last
  review instant, and the library snapshot fingerprint.
- Added `POST /v1/exam-plans/{plan_id}/rolling-replan` with bounded Monte Carlo options.
  It passes the current `replan_at` to the library, maps the `FULLY_OPTIMIZED` policy result
  into the existing plan view, persists a new row with `optimizer = "rolling"`, and
  supersedes the previous row.
- Added a **Rolling replan** action to the Exam planner pane and the typed client.
- Updated ADR 0176, help, OpenAPI, and tests.

## Not in this slice

- No automatic replan after reviews, plan-aware queue, Study Mode activation, or live
  budget authority. Those need a later ADR; F-01 remains open.
- The API remains synchronous and uses small Monte Carlo defaults.

## Verification

- API test: create plan, submit a real review, rolling replan; completed review count is
  reflected, the previous plan is superseded, and card/review-log rows are unchanged.
- `pnpm ci:backend`: ruff and mypy clean; **1251 passed, 7 skipped**.
- `pnpm ci:frontend`: passed.
- E2E: the pane creates, replans, and rolling-replans a plan.
- Docs/help/ownership/import gates passed; desktop smoke at schema 49.
- Optimizer pin: `d812ba8cf31ece81e00b8ff1342da2a1c8dde01e` (SLICE-10D); the adapter passes
  `replan_at=now` so a gap without reviews cannot place actions before the present.
