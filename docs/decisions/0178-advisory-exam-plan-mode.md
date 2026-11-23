---
title: "0178 — Advisory exam-plan mode"
summary: "Extend the plan read with a re-validated next card and budget from the app-derived ledger; the normal queue, submission path, one-active-card rule, and preset limits stay unchanged."
status: "Accepted"
date: "2026-11-23"
---

# 0178 — Advisory exam-plan mode

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0175 (plan store and pane), ADR 0176 (rolling replan), ADR 0177
  (staleness), and the optimizer's accepted ADR-0013 (Option 1 first), ADR-0014 (hybrid
  cadence), ADR-0018 (work-unit budget)

## Context

The optimizer's owner accepted the advisory-first live mode: the app keeps its normal queue,
normal `ReviewService` submission path, and one-active-card rule; it shows one re-validated
recommendation and owns the progress ledger and additional optimizer budget. The later
explicit optimizer session (Option 2) remains required but is a separate design.

The app already stores advisory plans, supports manual rolling replan, and reports staleness.
It can derive the ledger from real review logs without a new table.

## Decision

- Extend `GET /v1/exam-plans/latest` and `GET /v1/exam-plans/{id}` with:
  - `next_action`: the first action in today's plan order that is still in the current
    snapshot, not suspended or buried, and not reviewed since the plan was created;
  - `budget`: today's attempts used, the plan day's attempt cap, remaining attempts, and
    completed review count;
  - `advisory_reason`: `stale`, `budget_exhausted`, `no_plan_today`, `today_complete`, or
    `snapshot_unavailable` when no recommendation is shown.
- Derive the ledger from review logs since the plan's creation; do not add a table.
- Do not add a route, session `source_kind`, schema migration, review-path change, queue
  reorder, or Study Mode activation. Preset daily limits and the normal queue remain
  authoritative; the optimizer budget is an additional advisory guard.
- Use today's plan order as the cheap next-card surrogate (ADR-0014). Full rolling replans
  remain explicit/manual for now; automatic day-start or N-attempt replans are a later slice.
- Re-check snapshot freshness before showing a recommendation. A stale plan or exhausted
  budget falls back to the ordinary due schedule with a typed reason.
- The pane displays the recommendation and budget; no other screen consumes it yet.

## Consequences

- The first user-visible live behavior is safe and reversible: it changes no scheduling state,
  review log, queue, or allowance.
- The recommendation is advisory; the learner may review a different card from the normal
  queue. Option 2 is still needed for authoritative optimizer session selection and all-attempt
  budget accounting.
- F-01 remains a prerequisite for behavior fitting and any live claim; this mode reads current
  card state and existing logs only.
- The plan response carries the recommendation; the OpenAPI/client/help contracts are updated.
