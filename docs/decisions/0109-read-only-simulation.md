---
title: "0109 — Read-only simulation and workload forecasting"
summary: "fsrs-full commit a1c10c45d81c8fffd0272a6063997fea25e3800b ships a read-only simulation surface: ForecastService, WorkloadForecast, retention comparison,…"
status: "Accepted"
date: "2026-11-09"
---

# 0109 — Read-only simulation and workload forecasting

- **Status:** Accepted
- **Date:** 2026-11-09
- **Related:** ADR 0012–0020 (scheduling and sessions), ADR 0105 (media)

## Context

`fsrs-full` commit `a1c10c45d81c8fffd0272a6063997fea25e3800b` ships a read-only
simulation surface: `ForecastService`, `WorkloadForecast`, retention comparison, what-if
scenarios, and synthetic histories. It never schedules a card, writes a review log, or
changes a preset. The integration assessment and its app-side gap analysis are in
[Simulation](../architecture/simulation.md).

Using `ForecastService` directly would include suspended, buried, and soft-deleted cards,
would ignore app-owned deck retention overrides, and could not scope to a deck subtree or
Browser query. The product brief is revised to add REQ-SIM-001…003. The local editable
sibling is already at the simulation commit; CI and the frozen desktop backend still pin
the pre-simulation `790cb53…`.

## Decision

- **Scope-aware, read-only unit of work.** A per-request wrapper over
  `SqlContentUnitOfWork` exposes the fsrs `cards`/`presets`/`settings` ports.
  - It resolves the active card set with the existing content scope resolver (deck subtree
    and Browser grammar), then removes suspended and actively buried cards using the
    stored study day.
  - It filters `list_due_cards`/`list_new_cards` with a pagination-safe loop: return up to
    the requested limit, and return a short page only when the base query is exhausted.
    The loop is used instead of post-filtering a single page because `ForecastService`
    treats a short page as exhaustion.
  - It projects the nearest deck retention override onto cards without their own, using
    the same rule as real reviews.
  - Card writes raise; the wrapper never commits.
- **Endpoints.** `POST /v1/simulation/forecast` and
  `POST /v1/simulation/retention`, authenticated and user-scoped, with the standard error
  envelope.
  - Forecast supports the Schedule engine (`forecast`) and Upstream engine
    (`forecast_upstream`), plus Good/Profile outcomes, seed, replicates, optional review
    hour, optional deck/query scope, and daily caps.
  - The service dispatches explicitly; `ForecastRequest.method` is not trusted because
    `ForecastService.forecast` always runs Schedule.
  - Retention runs the Schedule grid with `method="grid"`; the official
    `optimal_retention` search is deferred. An empty or invalid grid is rejected at the
    API boundary (the library falls back to its 11-point default).
  - Request bounds: horizon 1–365 days, 2–10 retention points, 1–10 replicates, and a
    20,000,000 card-day budget (active cards × horizon × replicates × points).
- **Panel.** A `simulation` activity and panel (also in the command palette) with scope,
  horizon, outcome, engine, seed/replicate, and explicit **Run forecast** controls. The
  Schedule result shows new/learning/review bars plus the static due overlay, totals,
  mean/peak, total time, overloaded days, and truncation/backlog warnings. The Upstream
  result is labelled separately and never averaged with Schedule; its static overlay is
  not shown. Retention shows the grid, feasibility, and the budget recommendation.
  - Runs are explicit rather than on every control change; results carry a signature and
    data epoch so a late response is discarded and a library change marks the result
    stale without refetching.
  - The panel is read-only: no save, no persisted forecast, no writes.
- **Dependency and packaging.** Update the governed `FSRS_FULL_REF` to
  `a1c10c45d81c8fffd0272a6063997fea25e3800b` and the governance table. Rebuild the frozen
  desktop backend so its `_native` extension includes simulation; rebuild and smoke the
  installer. Local development uses the editable sibling.
- **No schema change.** Forecasts and comparisons are derived values; no Alembic revision,
  table, or schema-version bump. Persisting scenarios would be a separate decision.

## Consequences

- Learners can see the projected daily cost of their current settings and compare
  retention choices without changing anything.
- Schedule forecasts are CPU-bound (`cards × horizon`); the explicit Run, the card-day
  budget, and the threadpool route keep the interactive path bounded. There is no
  cancellation; a stale response is discarded client-side.
- Suspended, buried, and soft-deleted cards are excluded. A card currently buried is
  excluded from the whole forecast in this slice rather than re-entering after its burial
  day; a later refinement can shift its due.
- Upstream is not a product forecast: it samples its learner profile, ignores real step
  delays and timezone/DST, uses the first preset's parameters, and ignores replicates.
  The panel says so and never averages the two engines.
- Truncation is never feasible; backlog and pending new cards are surfaced.
- The official efficiency optimum, persisted scenarios, the scenario-comparison UI,
  synthetic-history UI, and tag/group/saved-search scopes remain deferred.
