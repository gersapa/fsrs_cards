---
title: "App-side personalized grade-model opt-in"
summary: "Wire the optimizer's explicit grade-model opt-in through the plan and comparison requests, return the selection disclosure, and show the generic/experimental notice in the Exam planner."
status: "Delivered"
date: "2026-11-23"
adrs: "0188"
---

# App-side personalized grade-model opt-in

## Objective

Finish the app side of optimizer ADR-0039: let the user opt in to a real
per-user grade model for plans and comparisons, feed the selected model into
planning, and disclose whether the generic preset or the experimental
personalized model produced the forecast (ADR 0188).

## Changes

- `infrastructure/exam_optimizer/selection.py` reads the user's reset-safe
  observations and calls `select_grade_model(..., personalized_opt_in=flag)`.
- `optimize_for_user`, `compare_for_user`, `evaluate_policy_for_user`, and
  `rolling_replan_for_user` accept `personalized_model`, pass
  `selection.model` as `grade_model`, and attach `selection.to_dict()` to the
  returned view.
- `ExamPlanView`/`PolicyComparisonView` carry `grade_model`; the plan view's
  `to_dict()` persists it in the immutable result snapshot.
- `CreateExamPlanSchema`, `CreateExamPlanFromPolicySchema`, and
  `CompareExamPoliciesSchema` add `personalized_model: bool = False`.
  `ExamPlanRequest`, its stored request payload, `ExamPlanOut`, and
  `PolicyComparisonOut` carry the flag/disclosure. Replan and rolling replan
  reuse the stored flag.
- The Exam planner has a default-off checkbox. The disclosure shows **Generic
  preset active**, **Experimental, small sample** with the failed guardrail
  counts, **Personalized model active**, or the
  `personalized_model_unavailable` warning. The comparison section uses the
  same checkbox and shows the same disclosure.

## Not in this slice

- No migration and no new table: only request fields, response fields, and
  existing JSON payloads change.
- No model artifact is persisted or loaded; fitting happens in memory per
  request.
- No scheduling or review-path change; plans remain advisory and read-only.
- No pooling with external history and no change to the optimizer's
  sufficiency thresholds.

## Verification

- `pnpm ci:backend`: **1318 passed, 7 skipped** (ruff, mypy, and the full
  SQLite suite).
- `uv run pytest tests/unit/exam_optimizer tests/integration/exam_compare
  tests/integration/exam_planning -q` passes.
- `uv run ruff check .` and `uv run mypy src` pass.
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`, and
  `pnpm client:test` pass.
- Targeted Vitest suites for the planner request, grade-model notice, and policy
  comparison pass; the workbench typecheck and build pass.
- The targeted `exam-planner.spec.ts` (including the default-off checkbox, the
  `personalized_model: false` request field, and the **Generic preset active**
  notice) and `exam-compare.spec.ts` Playwright specs pass.
- The optimizer pin moves to `8fa55f462f08a960812e68a4bc5f93337268c832`
  (optimizer ADR-0039), and the GitHub repository variable
  `FSRS_EXAM_OPTIMIZER_REF` was set to that commit.
