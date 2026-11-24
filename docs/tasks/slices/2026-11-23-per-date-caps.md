---
title: "Per-date attempt caps"
summary: "Expose YYYY-MM-DD=count per-date caps in the planner, validate and forward them, and return 422 for a sparse map instead of 500."
status: "Delivered"
date: "2026-11-23"
adrs: "0182"
---

# Per-date attempt caps

## Objective

Complete ADR 0182 by exposing the per-date attempt-cap map the planner API and adapter already
accept, without adding a contract change.

## Changes

- `parseDailyAttemptCaps` accepts newline- or comma-separated `YYYY-MM-DD=count` entries,
  requires a real calendar date and an integer `0..10_000`, and rejects duplicate dates with an
  actionable message.
- The Exam planner adds a full-width textarea, validates before posting, sends the map, and
  nulls the scalar daily cap when a map is present. The comparison request forwards the same
  map.
- The help explains that the map replaces the scalar cap and must cover every effective study
  day; a sparse map without allowed dates is rejected by the optimizer.
- The adapter now maps the optimizer's `InvalidScenario` (for example a missing study day) to
  the standard 422 validation envelope instead of a 500.

## Not in this slice

- No API value bound for the map (the UI enforces `0..10_000`; the API only requires `>= 0`).
- No per-date control in the comparison section beyond forwarding the planner map.
- No schema or migration change.

## Verification

- Workbench typecheck; 15 targeted Vitest tests for the model and comparison request; three
  exam-planner Playwright tests (create, per-date map, invalid input).
- Backend controls suite (6 tests), including a sparse-map 422 regression; ruff and mypy.
- Documentation and help-coverage gates.
