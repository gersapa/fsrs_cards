---
title: "0174 — Read-only adapter for fsrs-exam-optimizer"
summary: "Add fsrs-exam-optimizer as an editable dependency behind one app-owned adapter that builds read-only snapshots and scenarios; no API, UI, plan persistence, or review-path change."
status: "Accepted"
date: "2026-11-23"
---

# 0174 — Read-only adapter for fsrs-exam-optimizer

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0172 (retire `exam_revision`), [Overview](../architecture/overview.md),
  [Database](../architecture/database.md)

## Context

ADR 0172 removed the old `exam_revision` planner and its `revision_*` tables. The
replacement library, `fsrs-exam-optimizer`, now ships a read-only v0.1 contract with a
frozen `MemorySnapshot`/`ExamScenario`/`ScheduleResult` surface, an FSRS adapter over
`fsrs-full` 0.4.0, a no-review baseline, and a greedy baseline. Its Gate 1 offline benchmark
passes with zero writes. Its transition plan allows the app-side read-only adapter to start
before the later stochastic and orchestration slices.

The application must not import the optimizer throughout the codebase, must not leak ORM
objects into it, and must not let a plan write cards, `due`, or review logs.

## Decision

- Add `fsrs-exam-optimizer` 0.1 as an editable path dependency from `apps/api`.
- Confine imports to `infrastructure/exam_optimizer/` (plus tests); an architecture test
  enforces the boundary.
- Provide three adapters:
  - `snapshot.py` builds the neutral `MemorySnapshot` from `cards`, `presets`,
    `user_settings`, and the `browser_cards` projection, using the effective retention and
    stable card/preset versions for the fingerprint. Deck subtrees and tag scopes are
    resolved by the caller; suspended/buried flags travel on the card.
  - `scenario.py` builds `ExamScenario` from the user's timezone/day-start settings and an
    explicit exam request (exam instant, start, caps, allowed/blackout days, scope).
  - `result.py` maps `ScheduleResult` into an app-owned `ExamPlanView` and maps
    `PolicyComparison` into a `PolicyComparisonView`.
  - `factory.py` exposes `optimize_for_user` (greedy) and `compare_for_user` (the
    four-policy shadow comparison).
- Use the library's greedy engine for the first plan and its four-policy comparison for
  shadow diagnostics. Switching the plan engine to Monte Carlo is an `optimizer=`
  argument, not an adapter rewrite.
- Do not add an API route, a pane, plan storage, staleness behavior, or any
  `ReviewService`/session change in R2a.
- Pin the optimizer in CI (`FSRS_EXAM_OPTIMIZER_REPOSITORY`/`_REF`) and include it in
  deploy staging and the frozen desktop backend.

## Consequences

- The app now has one read-only path from its library data to a real optimizer result. Gate
  2 is proven on a synthetic SQLite library: a reviewed card is mapped, a feasible greedy
  plan is produced, and card/review-log rows are unchanged.
- The four-policy shadow comparison is also reachable (`compare_for_user`) with no
  persistence or UI. A realistic 25k Gate 3 shadow run remains pending; the app-side test
  covers a small synthetic library.
- The removed `revision_*` tables are not reused. R2b must add an app-owned plan store (new
  ADR) if plans are persisted or exposed in a pane.
- The optimizer's behavior/relearning model and Monte Carlo search are still future work;
  the greedy result is a deterministic proxy, not a calibrated forecast.
- The optimizer's F-01 (reset/sequence) guard remains relevant before behavior fitting or
  live use; R2a reads current card state only and does not fit models.
- CI and the packaged desktop backend now carry the optimizer library; the hosted image
  stages both siblings.
