---
title: "0175 — App-owned advisory exam plan store and pane"
summary: "Persist immutable optimizer results in one app-owned exam_plans table, expose a small /v1/exam-plans API, and add a read-only Exam planner pane; plans never shape queues."
status: "Accepted"
date: "2026-11-23"
---

# 0175 — App-owned advisory exam plan store and pane

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0174 (read-only optimizer adapter), ADR 0172 (retire `exam_revision`),
  [Database](../architecture/database.md), [Workbench](../architecture/workbench.md)

## Context

ADR 0174 established the adapter from app data to `fsrs-exam-optimizer` and proved a
read-only greedy plan and four-policy shadow comparison. The app still had no place to keep
a plan or show one. The old `revision_*` store was removed with `exam_revision`, so this is a
new app-owned contract.

A plan is advisory: it must not write cards, `due`, or review logs, and it must not change
the queue. The optimizer already returns a complete `ScheduleResult` with days, actions,
predictions, provenance, and warnings.

## Decision

- Add one app-owned table, `exam_plans` (migration `0051_exam_plans`, schema **49**). Each
  row is an immutable snapshot: status, exam/start instants, timezone, optimizer, request
  JSON, full result JSON, snapshot fingerprint, engine/memory provenance, and timestamps.
- A replan inserts a new row and marks the previous row `superseded_at`; the old row is
  never rewritten. `supersedes_plan_id` records the chain.
- Expose:
  - `POST /v1/exam-plans` — run the optimizer through the existing adapter and persist.
  - `GET /v1/exam-plans/latest` — the active snapshot.
  - `GET /v1/exam-plans/{plan_id}` — one snapshot.
  - `POST /v1/exam-plans/{plan_id}/replan` — a fresh static plan from the current state.
- Add a new **Exam planner** activity and panel. It creates a plan, shows daily actions,
  expected attempts, the cap, recall predictions, and warnings, and offers explicit replan.
  No drag, drag-to-schedule, or automatic replan.
- Keep the plan advisory: no queue, session, allowance, `due`, or review-log change.
  Study Mode's Exam option stays disabled.
- Include `exam_plans` in full `.fsz` archives and strip it in fresh restores; scoped
  `.fszd` archives do not carry user-global plans. Backups already include the database.
- Leave rolling replanning with a progress ledger, plan-aware queues, and live budget
  authority for a later ADR.

## Consequences

- The app can show a real optimizer plan end to end without changing review behavior.
- Plan history is append-only at the row level; a superseded row is marked, not deleted.
- The pane displays card IDs, not card content; a later slice can enrich names via the
  content service.
- The existing API client, OpenAPI snapshot, and help topic are updated; no review-path
  tests change.
