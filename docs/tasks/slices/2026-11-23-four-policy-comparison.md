---
title: "Read-only four-policy comparison"
summary: "Add a read-only compare endpoint and planner section showing the four policies, the primary E_D − E_B, uncertainty, and allowed-versus-used budgets."
status: "Delivered"
date: "2026-11-23"
adrs: "0183"
---

# Read-only four-policy comparison

## Objective

Make the optimizer's differentiator visible: how `FULLY_OPTIMIZED` compares with
`REGULAR_FSRS` and the other policies on the current library, with uncertainty, without
persisting or scheduling anything.

## Changes

- New `modules/exam_compare/` with `POST /v1/exam-plans/compare`, a typed request
  (`CompareExamPoliciesSchema`) and response (`PolicyComparisonOut`: run/scenario/snapshot
  identity, policies, primary comparison, warnings, and the neutral payload).
- The service builds the plan request and calls `compare_for_user` with
  `PolicyComparisonOptions` (default 10 evaluation rollouts, 1 search rollout, optional
  seeds); it never writes a plan, card, `due`, or review log. Invalid comparisons use the
  standard error envelope with `comparison_invalid`.
- The adapter re-exports the default policy list so `fsrs_exam_optimizer` imports stay inside
  `infrastructure/exam_optimizer/`.
- The Exam planner pane gains an on-demand **Compare policies** section showing the four
  policies, the primary `E_D − E_B`, uncertainty, attempted/time allowed versus used, and
  warnings. Time is labeled as the optimizer's evaluation time, not a study-time budget.
- Tests cover the four default policies, option passthrough, policy subsets, empty libraries,
  invalid policies and rollout bounds, the payload shape, and zero writes.

## Not in this slice

- No comparison persistence or "use as active plan".
- No scheduling, queue, or review-path change.
- No schema or migration change.

## Verification

- `tests/integration/exam_compare` and architecture tests pass (37); full mypy clean (251
  files); ruff clean.
- The OpenAPI snapshot, generated client, and `compareExamPolicies` method are regenerated.
- Targeted Vitest (5) passes; the comparison E2E is wired through the pane section.
- Full `pnpm ci:backend` 1296 passed / 7 skipped; `pnpm ci:frontend` passes.
