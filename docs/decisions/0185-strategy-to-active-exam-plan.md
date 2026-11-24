---
title: "0185 — Strategy-to-active exam plan"
summary: "Let a user turn one compared policy result into the active advisory exam plan by re-evaluating that policy, superseding the previous plan, and keeping the policy through replans."
status: "Accepted"
date: "2026-11-23"
---

# 0185 — Strategy-to-active exam plan

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0175 (plan store), ADR 0183 (read-only comparison), and the optimizer's
  ADR-0029 (four-policy evaluation)

## Context

The four-policy comparison is evidence: it shows how `FULLY_OPTIMIZED` and the other policies
perform, but it cannot change what Study Mode follows. An exam plan row is already the one
immutable advisory result that the session queue, next-card advisory, budget display, and
staleness checks read. Users need a direct way to turn a strategy they have just evaluated
into that plan without a second source of truth.

## Decision

- **A chosen policy becomes a fresh plan.** `POST /v1/exam-plans/from-policy` accepts the
  plan scenario fields plus `policy` and the comparison sampling options. It re-evaluates the
  chosen policy from the current snapshot (running the four-policy comparison so deltas and
  predictions stay consistent), maps the selected `PolicyResult` into the existing
  `ExamPlanView` shape, and supersedes the latest plan through the normal plan repository.
  The comparison payload itself is not persisted.
- **No schema change.** `policy` and `policy_options` live in `request_json`; the existing
  `optimizer` column carries the policy id. Only `feasible` and `partial` results can become a
  plan; `NO_REVIEWS`, unknown policies, and non-actionable results are rejected with the
  standard validation envelope.
- **The policy survives replans.** `Replan` re-runs the stored policy. `Rolling replan`
  selects the stored policy from the rolling comparison instead of hardcoding
  `FULLY_OPTIMIZED`. A policy-backed plan is never silently converted to another policy.
- **Staleness uses the app source fingerprint.** `PolicyComparisonOut` exposes
  `source_fingerprint`, and the mapped plan stores that value, so the existing staleness check
  compares like with like.
- **The pane makes activation explicit.** The comparison section offers a strategy selector
  (excluding `NO_REVIEWS` and non-actionable results) and **Use as active plan**; the parent
  pane updates its plan state. The representative-rollout caveat remains visible.
- **No creation-time policy dropdown and no saved comparison history.** Both remain future
  steps.

## Consequences

- The comparison becomes actionable with no migration and no second store: evaluate, choose,
  and the normal plan/session/advisory paths use the result.
- For multi-rollout comparisons the daily schedule is the first evaluation rollout while
  attempts are averaged; the pane says so, and the activated plan carries the same warning.
- A policy-backed plan consumes the same budget and staleness rules as any plan. Replanning
  re-evaluates the policy against the current library, so it can differ from the comparison
  that inspired it.
- The pre-existing `exam_plans.status` length risk (`String(16)` vs `insufficient_data`)
  remains; this route rejects non-actionable statuses, so it does not persist the long value.
