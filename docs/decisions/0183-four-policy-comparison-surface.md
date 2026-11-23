---
title: "0183 — Read-only four-policy comparison surface"
summary: "Expose the optimizer's four-policy comparison through a read-only endpoint and a planner section, with uncertainty and allowed-versus-used budgets; nothing is persisted or scheduled."
status: "Accepted"
date: "2026-11-23"
---

# 0183 — Read-only four-policy comparison surface

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0174 (shadow comparison), ADR 0175 (plan store), and the optimizer's
  ADR-0029 (four-policy evaluation; primary `E_D − E_B`)

## Context

The adapter already runs `compare_for_user` over a neutral snapshot and returns the four
policies, the five comparisons, uncertainty, and allowed-versus-used attempts/time. It has no
route, pane, or persistence, so the user only sees the single-policy plan and cannot see why
it differs from regular FSRS.

## Decision

- **New read-only endpoint.** `POST /v1/exam-plans/compare` accepts the same scenario fields
  as plan creation plus `policies` (default all four), `evaluation_rollouts` (default 10,
  1–1000), `search_rollouts` (default 1, 1–20), `search_seed`, and `evaluation_seed`. It
  returns `PolicyComparisonOut`: `run_id`, `scenario_id`, `snapshot_fingerprint`, `policies`,
  `primary_comparison`, `warnings`, and the full neutral `payload`.
- **No persistence and no writes.** The endpoint reads the current snapshot and never inserts
  a plan row, card, or review log. Plan persistence stays the plan store's job; a saved
  comparison is future work.
- **New module.** The route lives in `modules/exam_compare/` (its own `api.py`, `schemas.py`,
  `service.py`) so it can be built alongside the planner-controls work without editing
  `modules/exam_planning/`. The integration step registers its router in `app_factory.py`.
- **Pane section.** A new `PolicyComparisonSection` in the Exam planner pane adds an on-demand
  **Compare policies** action. It shows the four policy results, the primary `E_D − E_B`,
  uncertainty (SE/CI), attempts and time allowed versus used, and the warnings, with a
  standing caveat that the comparison is simulated and advisory. No automatic run.
- **Bounded defaults.** The interactive defaults (10 evaluation rollouts, 1 search rollout)
  keep the pane responsive; higher budgets stay available through the request.

## Consequences

- The optimizer's differentiator becomes visible without changing the review path or the
  plan store.
- The comparison is recomputed on demand from the current snapshot, so it can be stale
  relative to a plan but never schedules stale work; the pane says so.
- The new module and pane section add an API contract and one pane import, so the integrator
  regenerates OpenAPI and the client and wires the router and the section after the planner
  track lands.
- Persisting comparisons for history, and using a comparison as an active plan, remain future
  slices with their own ADR.
