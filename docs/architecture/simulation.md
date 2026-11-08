# Simulation and Forecasting

- **Status:** Integration assessment for a planned read-only **Simulation** area. **Not
  implemented.** No application code, API, schema, or dependency change has been made.
  Starting the slice requires a product-brief revision and an ADR.
- **Date:** 2026-11-08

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
- **One pin update.** CI and the governance table currently pin
  `FSRS_FULL_REF=790cb53` (before simulation). The simulation commit is
  `a1c10c4…`. Update the pin and this repository's recorded SHA when the slice starts;
  the local editable install already resolves the simulation code. Rebuild the desktop
  backend then so the frozen `_native` extension includes the new functions.
- **No migration.** Forecasts and scenario results are derived values. Persisting them
  would be a new app-owned table and a separate decision.

## The app-side gap: a scoped, filtered simulation unit of work

`ForecastService` only knows the fsrs store. In this application, suspension, burial, deck
subtrees, and browser-search scope are app-owned tables and query grammar. Using the
service directly would:

- include suspended and buried cards in the projected workload, and
- be unable to scope a forecast to a deck subtree or browser query.

The first slice therefore needs a small **read-only simulation UnitOfWork/card-repository
wrapper** that:

1. filters suspended and buried cards (the `browser_cards` projection already carries
   `suspended` and `burial_until`);
2. optionally filters to a deck subtree or browser query, resolved by the content service;
3. still exposes the standard fsrs card/preset/settings ports, so `ForecastService` is
   unchanged.

This is application code: `fsrs-full` is not modified.

## Planned first slice — not started

- **Backend module** `modules/simulation/`:
  - `POST /v1/simulation/forecast` — schedule method first; optional upstream/hybrid.
  - `POST /v1/simulation/retention` — grid comparison and recommendation.
  - Request bounds for horizon, retentions, replicates, and card-days.
  - User-scoped, read-only; existing error envelope.
- **Composition:** `ForecastService(fsrs_uow_factory, PyFsrsEngine(), app_clock,
  simulation_engine=RustSimulationEngine())`, behind the scoped wrapper.
- **Workbench:** a `simulation` panel with horizon/ratings/scenario controls, a workload
  chart, totals/peak/mean, overloaded days, and explicit truncation/backlog plus engine and
  assumption labels.
- **No schema migration and no new dependency.**

Deferred until the first slice is proven: interactive `optimal_retention`, persisted
scenarios, synthetic-history UI, and deck/query scoping beyond the initial wrapper.

## Performance and risks

- A schedule forecast is CPU-bound (`cards × horizon`). The fsrs-full measurements put a
  30k-card rebuild at roughly 1.5–2.5 s. Call it from a worker/thread, debounce slider
  changes, cancel stale requests, and cache by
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

**Planned, not started.** No code or configuration has changed. A product-brief revision
and an ADR are required before implementation.
