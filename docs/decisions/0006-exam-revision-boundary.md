---
title: "0006 — exam_revision boundary and persistence"
summary: "exam_revision is a planning library, not a scheduler. It consumes fsrs-core card states and produces deadline-driven plans. The application must persist plans…"
status: "Superseded"
date: "2026-10-31"
---

# 0006 — exam_revision boundary and persistence

- **Status:** Superseded by ADR 0172
- **Date:** 2026-10-31

## Context

`exam_revision` is a planning library, not a scheduler. It consumes fsrs-core card states
and produces deadline-driven plans. The application must persist plans without moving
planning logic into the app or writing review state.

## Decision

- `exam_revision` is an editable path dependency; the planner is linked into the
  backend, not run as a service.
- The planning module implements `PlanningReader` and `PlanRepository` against SQLite.
- `Planner.generate_plan` is read-only; the caller saves `result.plan`. `replan` returns a
  new version that the caller saves.
- Plans are append-only versions with a reason, diff, days, planned reviews, adjustments,
  and capacity observations.
- Persist the full `PlanRequest` as versioned JSON plus normalized rows. The suggested
  SQL in the library docs is lossy; do not persist only those columns.
- `FsrsRetrievalModel` receives the relevant presets.
- Plans never write cards, `due`, or review logs. Actual reviews go through
  `ReviewService`.
- Feasibility and capacity are reported honestly, including gap and options.

## Consequences

- Plan history is immutable; corrections are new versions.
- Planning tests need deterministic clocks and plan IDs.
- The queue may follow a plan, but plan adjustments are stored separately from card due
  dates.
