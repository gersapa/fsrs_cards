---
title: "0186 — Opt-in mid-review optimizer rollover"
summary: "Add a profile-local setting that ends an expired optimizer session, refreshes the plan once, and starts today's session when a review crosses the study-day boundary."
status: "Accepted"
date: "2026-11-23"
---

# 0186 — Opt-in mid-review optimizer rollover

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0179 (explicit optimizer session) and ADR 0181 (cadence and day rollover)

## Context

An optimizer session is bound to its plan's study day. A review submitted after the boundary
is rejected with `optimizer_session_expired` and rolled back. Today the Review panel only
shows a hint asking the user to reopen **Exam optimized**; the Study Mode header performs the
rollover on start, but it mounts only in the Decks activity, so it cannot react while the user
is reviewing.

## Decision

- **Opt-in, profile-local setting.** A boolean in Settings → Study, default **off**, enables
  automatic rollover. When off, the existing status hint remains; the setting never reaches
  the backend.
- **One typed event, one always-mounted controller.** The Review panel emits
  `session.rolloverRequested` for `optimizer_session_expired` only when the setting is on, the
  session mode is `optimizer`, and a session id exists. A shell controller mounted in the
  Workbench (not the Decks-only header) subscribes once, dedupes by expired session id, and
  performs at most one attempt.
- **The attempt:** end the expired session with `reason="optimizer_rollover"`; read the latest
  plan and refresh at most once for `stale`, `no_action`, or `no_plan_today`, but **never**
  for `budget_exhausted` (a rolling replan resets the budget window); start today's optimizer
  session. On failure, start one normal session and report
  `optimizer_rollover_failed`.
- **No replay.** The rejected grade was rolled back; the controller never resubmits it. The
  card stays unreviewed and appears again only if the new queue includes it.
- **Event resync.** The controller emits `session.ended`/`session.started` and persists the
  study mode; the header listens and reloads its plan/active state. The helper is shared with
  the header's user-initiated rollover so both paths behave the same.
- **No backend change.** The existing end, latest-plan, rolling-replan, and start endpoints
  suffice. An atomic `POST /v1/sessions/{id}/rollover` is future hardening, not this decision.

## Consequences

- Users who want a seamless exam session get one, while the default remains predictable and
  the status hint explains the manual path.
- The budget cannot be refreshed by a boundary event; an exhausted budget still falls back.
- The controller must be idempotent per expired session because `startSession` pauses other
  active sessions; a second handler could otherwise replace the new session.
- A review submitted at the boundary is not lost from history because it was never accepted;
  the learner rates the card again if it is still shown.
