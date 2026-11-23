---
title: "Read-only four-policy shadow comparison"
summary: "Expose compare_for_user over the app snapshot so the four-policy comparison can run without a route, pane, persistence, or review-path change."
status: "Delivered"
date: "2026-11-23"
adrs: "0174"
schema: "48"
---

# Read-only four-policy shadow comparison

## Objective

Add the transition plan's shadow step: run the optimizer's four-policy comparison beside the
normal app behavior, with no user-visible change and no writes.

## Changes

- Added `compare_for_user` to the read-only adapter. It builds the same neutral snapshot and
  scenario as `optimize_for_user`, calls `compare_policies`, and returns an app-owned
  `PolicyComparisonView` with the full diagnostic payload.
- Re-verified the adapter against the optimizer's four-policy/Monte Carlo landing and then
  against SLICE-10; the CI pin is now
  `a4a732c22589b34237ce5d003141a19da500cc2f`. An earlier import failure came from the shared
  dirty worktree during an in-progress SLICE-10 edit, not from a pushed commit; verify the
  import against the pinned commit before moving the variable.
- Added a Gate 3 smoke test on a real temporary SQLite library: all four policies and all
  five comparisons are present, and card rows and review-log counts are unchanged.

## Not in this slice

- No API route, pane, persisted shadow result, staleness, or Study Mode behavior.
- The realistic 25k Gate 3 comparison report is still pending; the app test uses a small
  synthetic library. The optimizer's own GATE-1B 25k run is recorded in its repository.

## Verification

- `apps/api/tests/integration/exam_optimizer/` — **3 passed** (snapshot, greedy plan,
  shadow comparison), including zero-write checks.
- `pnpm ci:backend` — ruff and mypy clean; **1247 passed, 7 skipped**.
- `pnpm ci:frontend` passed; no production frontend change.
- Desktop: frozen backend rebuilt; `pnpm desktop:smoke` passed at schema 48.
- Documentation gates and `pnpm docs:check` passed.
