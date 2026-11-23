---
title: "Advisory exam plan store, API, and pane"
summary: "Persist immutable optimizer results in exam_plans, expose /v1/exam-plans, and add an Exam planner pane; plans stay advisory and never change queues or scheduling state."
status: "Delivered"
date: "2026-11-23"
adrs: "0175"
schema: "49"
---

# Advisory exam plan store, API, and pane

## Objective

Give the read-only optimizer adapter a place to keep a plan and a way for the learner to
create and inspect one, without touching the review path, queue, allowances, or Study Mode.

## Changes

- Migration `0051_exam_plans` adds the app-owned `exam_plans` snapshot table and bumps the
  schema to **49**. A replan inserts a new row and marks the previous one superseded.
- New `modules/exam_planning/` service and API:
  `POST /v1/exam-plans`, `GET /v1/exam-plans/latest`, `GET /v1/exam-plans/{id}`, and
  `POST /v1/exam-plans/{id}/replan`.
- New **Exam planner** activity and panel: exam instant, daily attempt cap, greedy or Monte
  Carlo, deck scope, create/replan, daily actions/attempts, predictions, and warnings.
- The plan engine defaults to greedy for response time; Monte Carlo is selectable.
- `exam_plans` is included in full `.fsz` archives and stripped in fresh restores; scoped
  `.fszd` archives do not carry user-global plans.
- OpenAPI/client regenerated; help topic `exam-planner` added.

## Not in this slice

- No plan-aware queue, rolling replan with a progress ledger, live budget authority, or
  Study Mode activation. Those remain a later ADR.
- The pane shows card IDs, not card titles.
- Superseded plans are retained but not listed in the pane.

## Verification

- API tests: create/latest/get/replan, unknown-plan 404, past-exam 422, and no card or
  review-log writes.
- `pnpm ci:backend`: ruff and mypy clean; **1250 passed, 7 skipped**.
- Migration tests and the disposable round-trip; schema 49.
- Workbench: 133 test files (including the new helper suite), typecheck, and build;
  `pnpm ci:frontend` passed.
- E2E: `exam-planner.spec.ts` creates and replans a plan through the pane.
- Documentation, help-coverage, ownership, import-boundary, and migration-head gates
  passed.
- Desktop: frozen backend rebuilt, `pnpm desktop:smoke` ok at schema 49.
