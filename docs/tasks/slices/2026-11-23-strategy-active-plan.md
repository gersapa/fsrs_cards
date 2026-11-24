---
title: "Strategy to active exam plan"
summary: "Let a compared strategy become the active exam plan by re-evaluating it, superseding the previous plan, and keeping the policy through replans."
status: "Delivered"
date: "2026-11-23"
adrs: "0185"
---

# Strategy to active exam plan

## Objective

Make the read-only four-policy comparison actionable: choose a strategy and make its schedule
the plan that Study Mode, the advisory next card, and the optimizer session follow, without a
second source of truth or a migration.

## Changes

- `ExamPlanView.from_policy_result` maps one `PolicyResult` into the existing plan shape,
  including baseline/denominator, policy, evaluation rollouts, the representative-rollout
  flag, and provenance. `rolling._view` now delegates to it.
- `PolicyComparisonView`/`PolicyComparisonOut` expose `source_fingerprint`, so a persisted
  plan's staleness compares the app source fingerprint rather than the memory fingerprint.
- `evaluate_policy_for_user` re-evaluates the chosen policy from the current snapshot; it
  rejects `NO_REVIEWS`, unknown policies, and results that are not `feasible`/`partial`.
- `POST /v1/exam-plans/from-policy` supersedes the latest plan and stores `policy` plus its
  sampling options in `request_json`, with `optimizer` set to the policy id.
- `Replan` re-runs the stored policy; `Rolling replan` selects the stored policy instead of
  hardcoding `FULLY_OPTIMIZED`. Neither silently changes the strategy.
- The comparison pane adds a strategy selector (excluding `NO_REVIEWS` and non-actionable
  rows), **Use as active plan**, the representative-rollout caveat, and a parent callback
  that updates the displayed plan. The client gains `createExamPlanFromPolicy`.

## Not in this slice

- No comparison-history table or saved comparison payloads.
- No strategy dropdown at ordinary plan creation.
- No schema or migration change; the status length risk for `insufficient_data` remains a
  separate follow-up.
- No scheduling writes outside the normal plan store; cards and review logs are untouched.

## Verification

- Backend: three new `from-policy` integration tests (supersede, replan/rolling keep the
  policy; `REGULAR_FSRS`; `NO_REVIEWS`/unknown rejection), the comparison `source_fingerprint`
  assertion, and zero card/log writes. Targeted suites, ruff, and mypy pass.
- Frontend: workbench typecheck; 17 targeted Vitest tests for the model, summary, selector,
  and request builder; the compare→activate Playwright spec passes.
- Contract: OpenAPI and the generated client regenerated; client typecheck/test pass.
- Docs: ADR 0185, help, architecture, roadmap, and this record; documentation/help gates pass.
