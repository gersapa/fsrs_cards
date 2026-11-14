---
title: "Simulation and Forecasting"
summary: "fsrs-full commit a1c10c45d81c8fffd0272a6063997fea25e3800b adds simulation, workload forecasting, retention experiments, and synthetic histories. The…"
status: "Active"
date: "2026-11-09"
---

# Simulation and Forecasting

- **Status:** Read-only **Simulation** area implemented (ADR 0109): two endpoints, a
  scope-aware read-only unit of work, and the Simulation panel. No schema migration and no
  persisted forecasts. Scenario/synthetic-history UI, the official
  `optimal_retention` action, and tag/group/saved-search scopes remain deferred.
- **Date:** 2026-11-09

## What fsrs-full provides

`fsrs-full` commit `a1c10c45d81c8fffd0272a6063997fea25e3800b` adds simulation, workload
forecasting, retention experiments, and synthetic histories. The authoritative description
is `Kuremo/fsrs-full/docs/simulation.md` in the workspace.

The public surface this repository would use:

- `fsrs_core.application.ForecastService` — workload forecasts, scenario comparison,
  retention grids/recommendations, and synthetic histories.
- `fsrs_core.ports.simulation.SimulationEngine` — the aggregate-simulator port.
- `fsrs_core.adapters.fsrs.RustSimulationEngine` — the native implementation already
  shipped in the existing `fsrs_core._native` extension.
- `fsrs_core.domain.simulation` — `ForecastRequest`, `WorkloadForecast`, `ProjectedDay`,
  `RetentionComparison`, `RetentionRecommendation`, `WhatIfScenario`,
  `ScenarioComparison`, `SyntheticHistory`, and their profiles/limits.

Two engines share one vocabulary and are never averaged:

| Engine | Behaviour |
|---|---|
| **Schedule** | Drives the real `SchedulerEngine` day by day. Honours learning/relearning steps, study days, DST, daily limits, and new-card introduction. Default for product forecasts. |
| **Upstream** | Wraps `fsrs 6.6.2`'s aggregate simulator (`simulate`, `expected_workload`, `optimal_retention`). Fast and seeded, but has no timezone, DST, or real step delays. |

Simulation is **read-only**: it never schedules a card, writes a review log, changes a
preset, or adds a persistence query. `ForecastService` pages through the existing
`list_due_cards` and `list_new_cards` ports. No schema migration is involved.

## Dependency assessment

- **No new Python package.** Simulation lives in the existing `fsrs-full` distribution and
  its native extension. The runtime dependency list is unchanged (`tzdata`), and
  `uv lock --check` passes against the current lockfile.
- **No new frontend package.** The workbench has no chart library; the existing Graphics
  Statistics charts are hand-built SVG. A simulation panel can reuse that approach.
- **The fsrs ports already match.** `SqlUnitOfWorkFactory`, `SqlCardRepository`,
  `SqlPresetRepository`, and `SqlUserSettingsRepository` satisfy the service's loading
  path. A smoke run against a temporary library produced a 7-day schedule forecast and a
  retention comparison without adapter changes.
- **Pin update.** CI and the governance table now pin
  `FSRS_FULL_REF=a1c10c45d81c8fffd0272a6063997fea25e3800b` (the simulation commit).
  Rebuild the desktop backend so the frozen `_native` extension includes the new
  functions.
- **No migration.** Forecasts and scenario results are derived values. Persisting them
  would be a new app-owned table and a separate decision.

## The app-side gap: a scoped, filtered simulation unit of work

`ForecastService` only knows the fsrs store. In this application, suspension, burial, deck
subtrees, and browser-search scope are app-owned tables and query grammar. Using the
service directly would:

- include suspended and buried cards in the projected workload, and
- be unable to scope a forecast to a deck subtree or browser query.

The delivered slice uses a small **read-only simulation UnitOfWork/card-repository
wrapper** that:

1. filters suspended and actively buried cards using the stored study day, and restricts
   the scope to active card definitions (soft-deleted notes/cards are absent);
2. filters to a deck subtree or Browser query, resolved by the content service in the same
   session;
3. pages the underlying card repository internally, returning up to the requested limit and
   a short page only on true exhaustion (the forecast service treats a short page as the
   end);
4. projects the nearest deck retention override onto cards without their own; and
5. exposes the standard fsrs card/preset/settings ports, so `ForecastService` is unchanged.

This is application code: `fsrs-full` is not modified. Card writes raise; the wrapper never
commits.

## Delivered first slice

- **Backend module** `modules/simulation/`:
  - `POST /v1/simulation/forecast` — Schedule (default) or Upstream engine, Good/Profile
    outcomes, seed/replicates, optional deck/query scope, and daily caps.
  - `POST /v1/simulation/retention` — Schedule grid comparison and budget recommendation;
    `method="grid"`, so the official optimum is deferred.
  - Request bounds: horizon 1–365, 2–10 retention points, 1–10 replicates, and a
    20,000,000 card-day budget.
  - User-scoped, read-only; existing error envelope (`simulation_too_large` for the bound).
- **Composition:** a fresh `ForecastService(scoped_factory, PyFsrsEngine(), app_clock,
  simulation_engine=RustSimulationEngine())` per request; the scoped factory is never an
  app-lifetime singleton.
- **Workbench:** a `simulation` activity/panel (also the command palette) with scope,
  horizon, outcome, engine, seed/replicate controls, an explicit Run, a new/learning/review
  workload chart with the static due overlay, totals/mean/peak/time, overloaded days, and
  truncation/backlog warnings. Retention shows the grid table and budget recommendation.
  Results carry a signature and data epoch; a library change marks them stale without a
  refetch.
- **No schema migration, no new dependency, no persisted forecasts.**

Deferred: interactive `optimal_retention`, persisted scenarios, scenario-comparison UI,
synthetic-history UI, tag/group/saved-search scopes, and a background snapshot cache.

## Performance and risks

- A schedule forecast is CPU-bound (`cards × horizon`). The fsrs-full measurements put a
  30k-card rebuild at roughly 1.5–2.5 s. The delivered slice runs sync `def` routes in
  FastAPI's threadpool, enforces a card-day budget, uses an explicit **Run forecast**, and
  discards stale client responses by signature/epoch. A background snapshot cache and
  finer-grained debounce remain deferred; the memoization key is
  `(library generation, parameters, retention, limits, profile, seed, horizon)`.
- `optimal_retention` runs many simulations and cannot be cancelled. Keep it off the
  interactive path; expose it as an explicit action. `method="auto"` skips it above 200k
  card-days.
- Schedule and upstream results are labelled separately and never averaged.
- A truncated horizon is never "feasible": surface `truncated`, `backlog_at_end`, and
  `pending_new_at_end`.
- Invalid probability rows, zero horizons, and over-deck cards raise `SimulationError`;
  map them to the standard 4xx envelope.

## Verification plan

- API contract and DTO mapping, request bounds, seeded determinism.
- Scoped-wrapper tests: suspended/buried exclusion, deck subtree, browser query.
- A seeded library forecast with known totals, plus retention-comparison feasibility.
- Vitest panel/model tests and a Playwright forecast flow.
- Rebuild the desktop backend and run `pnpm desktop:smoke`; run CI with the updated
  `FSRS_FULL_REF`.

## Status

**Delivered (ADR 0109).** The endpoints, scoped read-only wrapper, and Simulation panel are
implemented. Forecasts and comparisons remain derived and unpersisted; they never write
cards, review logs, presets, or settings.
