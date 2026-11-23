---
title: "0181 — Optimizer cadence, day rollover, and session budget visibility"
summary: "Starting Exam optimized refreshes a stale or empty-day plan once, rolls an expired optimizer session into today's plan, and exposes the session budget and pending queue."
status: "Accepted"
date: "2026-11-23"
---

# 0181 — Optimizer cadence, day rollover, and session budget visibility

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0178 (advisory mode), ADR 0179 (explicit optimizer session), and the
  optimizer's ADR-0014 (cheap next-card shortcut plus periodic full replans)

## Context

The explicit optimizer session is authoritative only while its plan is fresh and its study
day matches. Today the user must replan manually, and an optimizer session that crosses the
study-day boundary raises `optimizer_session_expired`. The session view carries the optimizer
settings as an untyped JSON blob, so the Study Mode header cannot show used/allowed attempts
or the pending queue.

## Decision

- **One automatic refresh on start.** When the user starts **Exam optimized** with no active
  optimizer session, the workbench reads the latest plan. If the plan is stale or has no
  action for today, it calls the existing rolling-replan endpoint once and then starts
  `optimizer: true`. If the refresh fails or the refreshed plan is still not actionable, it
  starts the normal queue and reports a typed fallback. Nothing refreshes in the background.
- **Day rollover.** If an active optimizer session exists, resume it when its stored plan day
  is today. If the day differs, end it with `ended_reason = "optimizer_rollover"`, perform the
  same one-refresh check, and start a new optimizer session for today. A
  `optimizer_session_expired` response during a review is surfaced as a typed state that
  triggers this single rollover attempt; a second failure falls back to the normal queue.
- **Typed budget.** `SessionSummaryOut` gains `optimizer_budget`
  (`plan_id`, `study_day`, `attempt_cap`, `attempts_used`, `remaining`) derived from
  `settings_json["optimizer"]`, or `null` for non-optimizer sessions. The Study Mode header
  shows `used / cap` and the remaining count; the existing `SessionStateOut.items` supplies
  the pending-queue preview (planned items in ordinal order).
- **No schema or scheduling change.** Plans stay advisory snapshots; `ReviewService` remains
  the only writer to cards, review logs, and the all-attempt cap. `ended_reason` is an
  existing free-text column, so `optimizer_rollover` needs no migration.

## Consequences

- A day of exam study starts with one fresh plan without a separate trip to the planner, and
  a session is never stranded at midnight.
- The one-refresh rule is deliberately conservative: the app does not silently replan while
  the user is reviewing, and a failed refresh degrades to normal review instead of blocking.
- The session header and Study Mode share one typed budget source; the untyped
  `settings["optimizer"]` blob remains for internal use only.
- The frontend gains an E2E flow for stale-plan refresh and day rollover; the backend gains
  one typed response field and no new route.
