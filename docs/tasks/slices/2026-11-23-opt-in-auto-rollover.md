---
title: "Opt-in automatic mid-review rollover"
summary: "Add a default-off profile setting and a shell controller that ends an expired exam session, refreshes once, and starts today's session during review."
status: "Delivered"
date: "2026-11-23"
adrs: "0186"
---

# Opt-in automatic mid-review rollover

## Objective

Remove the manual “reopen Exam optimized” step for users who want it, without changing the
default behavior or the review submission path.

## Changes

- New profile-local preference (`fsrs-cards.optimizer.auto-rollover.v1`, default off) with a
  Settings → Study toggle and help.
- `ReviewPanel` emits `session.rolloverRequested` on `optimizer_session_expired` only when the
  setting is on, the session is optimizer, and a session id exists; otherwise it keeps the
  status hint.
- New `shell/optimizerRollover.ts` pure helpers (`autoRolloverRefreshReason`,
  `shouldRequestRollover`, `refreshPlanOnce`, `rolloverOptimizerSession`) shared with the Study
  Mode header. Automatic rollover refreshes only stale/empty plans, never an exhausted budget.
- New `useOptimizerRollover` controller mounted in the Workbench: dedupes by expired session
  id, performs one end → refresh → start attempt, emits session events, persists the mode, and
  falls back to a normal session with `optimizer_rollover_failed`.
- The Study Mode header uses the shared helpers and resyncs on session events. The rejected
  grade is never replayed.

## Not in this slice

- No backend change; the existing end/start/rolling-replan endpoints are used.
- No automatic rollover when the setting is off.
- No background polling or scheduled refresh.
- No atomic rollover endpoint; that remains future hardening.

## Verification

- Preference tests (default off, round-trip, malformed values, subscribers) and rollover helper
  tests (stale → end/replan/start, exhausted budget → no replan, fallback, failure) pass.
- Targeted Playwright: the real Study Mode rollover spec plus the new mocked 409 auto-rollover
  spec pass.
- Workbench typecheck and the existing planner/comparison E2E remain green.
