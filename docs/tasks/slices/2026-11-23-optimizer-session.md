---
title: "Explicit optimizer session"
summary: "Add the optimizer session mode: today's plan queue, typed fallback, and an all-attempt daily cap enforced alongside preset claims through ReviewService."
status: "Delivered"
date: "2026-11-23"
adrs: "0179"
schema: "50"
---

# Explicit optimizer session

## Objective

Implement Option 2 from the optimizer's ADR-0013: an explicit session whose queue is today's
exam plan and whose daily attempt cap is authoritative, without adding a second review path.

## Changes

- `review_sessions.mode` and `review_session_items.source_kind` accept `optimizer`; schema
  50 via migration `0052_optimizer_session_mode`. SQLite rebuilds both tables from their
  stored DDL, preserves indexes, and verifies foreign keys; PostgreSQL replaces the named
  checks. Downgrade maps optimizer rows to `normal` before narrowing.
- `POST /v1/sessions` accepts `optimizer` (latest plan) or `optimizer_plan_id`. The session
  queue is today's plan action order after re-validating active, unsuspended, unburied, and
  incomplete cards. The plan fingerprint must be current.
- Stale, missing, non-actionable, empty-day, or exhausted plans fall back to a normal due
  session and record `optimizer_fallback`. An explicit unknown plan is a 404.
- Plan identity, creation time, study day, cap, attempts used, and fingerprint are stored in
  `settings_json['optimizer']`.
- The `ReviewService` commit hook counts every review attempt for the plan day since plan
  creation (learning and relearning included) and rejects attempts above the cap with
  `optimizer_budget_exhausted`. Preset NEW/REVIEW claims still run first; optimizer items are
  not added to the ahead/filtered bypass. A different plan day raises
  `optimizer_session_expired`; retries skip both checks.
- Study Mode enables **Exam optimized** for a fresh plan with a today action or an active
  optimizer session, resumes an active session instead of restarting it, and reports
  fallback reasons in the status bar.
- Tests cover the queue order, fallbacks, unknown plans, cap rejection, preset interaction,
  day expiry, stale restarts, the migration round-trip, and the Study Mode availability
  model.

## Not in this slice

- Automatic replanning or day-boundary session rollover.
- A hosted PostgreSQL all-attempt ledger or constraint; learning/relearning submissions do
  not hold the preset claim lock, so a small concurrent race remains there.
- A queue preview or per-card budget display beyond the Study Mode hint.

## Verification

- Backend: ruff, mypy, and the full pytest suite pass (1261 passed, 7 skipped).
- Migration: SQLite upgrade/downgrade/upgrade plus `test_migration_0052.py`; migration head
  and schema constants are 50 / `0052_optimizer_session_mode`.
- Contract: OpenAPI export, generated client, client typecheck and 55 client tests pass.
- Frontend: workbench typecheck, 1169 Vitest tests, and the Study Mode E2E pass.
- Docs: documentation, help, ownership, and generated-index gates pass.
