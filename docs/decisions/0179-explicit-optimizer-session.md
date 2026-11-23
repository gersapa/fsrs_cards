---
title: "0179 — Explicit optimizer session"
summary: "Add an optimizer session mode whose queue comes from today's plan and whose all-attempt cap is enforced in addition to preset claims; the submission path stays ReviewService."
status: "Accepted"
date: "2026-11-23"
---

# 0179 — Explicit optimizer session

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0174 (optimizer adapter), ADR 0175 (plan store and pane), ADR 0176
  (rolling replan), ADR 0177 (staleness), ADR 0178 (advisory mode), and the optimizer's
  ADR-0013 (Option 2), ADR-0014 (hybrid cadence), ADR-0018 (work-unit budget)

## Context

The advisory mode shows a next card and budget but leaves the normal queue in charge. The
optimizer's accepted ADR-0013 requires Option 2: an explicit session whose queue is the plan,
with an authoritative all-attempt daily budget. The app already stores plans, validates
card eligibility, derives a review ledger from real logs, and detects staleness.

## Decision

- Add `optimizer` to the session mode and item-kind vocabularies. The session stores plan
  identity and budget metadata in `settings_json["optimizer"]`: `plan_id`,
  `plan_created_at`, `study_day`, `attempt_cap`, `attempts_used`, and
  `snapshot_fingerprint`. No new session columns are added.
- Start with `optimizer: true` (latest plan) or an explicit `optimizer_plan_id`. An explicit
  unknown plan returns `ExamPlanNotFound`; an absent latest plan, stale plan, non-actionable
  status, missing day, completed day, or exhausted cap falls back to a normal due session and
  records the typed reason in `coverage_json["optimizer_fallback"]`.
- Only `feasible` or `partial` plans are actionable. The queue is today's plan action order,
  re-validated against the current snapshot: missing, soft-deleted, suspended, or buried
  cards and cards reviewed since plan creation are dropped; duplicate actions are removed;
  the queue is trimmed to `attempt_cap - attempts_used`. The plan order is authoritative and
  is not re-sorted by the normal queue policy.
- The optimizer cap counts **every** review attempt for the plan day with
  `review_time >= plan_created_at`, including learning and relearning. It is enforced inside
  the existing `ReviewService` commit hook after the review log is pending, so a rejected
  attempt rolls back the card, log, item tag, and any preset reservation together.
- Preset NEW/REVIEW claims still run first and are never bypassed. The optimizer cap is an
  additional limit, not extra allowance. Optimizer logs still count toward preset limits and
  appear in the statistics kind breakdown.
- A retry with the same review-log id skips the budget check. A submission whose `review_at`
  falls on a different study day than the stored plan day raises
  `OptimizerSessionExpired`.
- Study Mode enables **Exam optimized** only when the latest plan is fresh and has a today
  action, or when an active optimizer session exists. Selecting it resumes/focuses an active
  optimizer session instead of creating a new one, because any review since plan creation
  makes the plan stale. Starting a new session uses `optimizer: true`.
- Plans remain read-only: they never write cards, `due`, or review logs. The only writer is
  `ReviewService` through the normal session path.

## Consequences

- Optimizer sessions are authoritative for selection while preset allowances remain the
  first gate. A plan action that needs a preset slot the learner has already used will be
  refused; the app does not silently bypass it.
- The optimizer's daily plan can be sparse. On days with no planned actions, the app falls
  back to the normal queue. This slice does not add automatic replanning or a day-boundary
  session rollover.
- PostgreSQL learning/relearning submissions do not hold the preset claim lock, so the
  all-attempt cap has a small concurrent race on hosted libraries. Local-first SQLite
  serializes writers; a hosted ledger or constraint is later work.
- Replanning or rolling replanning refreshes the plan and starts a new budget window, as
  defined by the stored plan record's creation time.
