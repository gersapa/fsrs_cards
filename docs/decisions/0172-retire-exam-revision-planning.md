---
title: "0172 — Retire the exam_revision integration and the old planner"
summary: "exam_revision and the Planner pane are removed. RSD stays browser-only, Study Mode keeps a dormant Exam option, and the new fsrs-exam-optimizer will own exam planning in a later slice."
status: "Accepted"
date: "2026-11-22"
---

# 0172 — Retire the exam_revision integration and the old planner

- **Status:** Accepted
- **Date:** 2026-11-22
- **Supersedes:** ADR 0006 (exam_revision boundary and persistence), ADR 0020
  (exam priority versus user priority)
- **Amends:** ADR 0019 (statistics and plan staleness), ADR 0056 (Study Mode selector), and
  the sibling/dependency references in ADRs 0001, 0010, 0012, 0022, 0045, 0087, 0095, and
  0097
- **Related:** [Scheduling](../architecture/scheduling.md),
  [Database](../architecture/database.md), [Workbench](../architecture/workbench.md)

## Context

`exam_revision` was the first deadline-planning library. The application implemented its
planning ports, persisted append-only plans, and exposed a Planner pane plus plan staleness
on ahead/filtered reviews. A separate `fsrs-exam-optimizer` library now supersedes it. That
library works directly with `fsrs-full`/`fsrs_core`, owns its own neutral contracts, and is
still documentation-only, so the application cannot integrate it yet.

The old planner also blocked a clean boundary: it imported the library's domain objects
through the app's persistence and HTTP layers, owned six tables, and required a dormant
plan-aware Study Mode. The owner accepted losing the old Planner pane, the plan-driven Study
Mode state, and the existing plan history because the `.fsz`/`.fszd` formats are not yet
stable or permanent.

## Decision

- Remove `exam_revision` completely: the dependency, backend planning module and
  infrastructure, `/v1/plans*` routes, planning tests, six `revision_*` tables, the health
  version field, and the ahead/filtered staleness hook.
- Drop the planning tables in migration `0050_retire_exam_planning` and bump the library
  schema to **48**. Existing plan history is not migrated.
- Remove the Planner panel, activity, command, help topic, and saved-layout support. A
  stored layout that used the Planner migrates to layout version 10: the panel is dropped,
  the activity falls back to Home, and Dockview state is cleared.
- Keep RSD in the browser. Its default target is always today + 30 days and it no longer
  reads a plan.
- Keep the SRS/Exam Study Mode selector. SRS remains authoritative; Exam is visible,
  disabled, and dormant until the new optimizer ships.
- The app keeps its direct `fsrs-full` dependency for reviews, sessions, and RSD. When the
  new optimizer is integrated, the dependency direction becomes
  `fsrs_cards → fsrs_exam_optimizer → fsrs_full` plus the app's direct `fsrs-full` use.
- Plans remain forecasts in principle and never write cards, `due`, or review logs; the
  future optimizer adapter must preserve that rule.

## Consequences

- The product has no exam planning until the new optimizer's read-only pane is integrated.
  This is intentional and tracked as the next slice.
- Old `.fsz`/`.fszd` archives that declare `revision_*` sections are rejected by the
  manifest section allowlist. Because the archive format is not yet stable, no compatibility
  shim is added.
- Study Mode no longer changes queues; the Exam option is a disabled placeholder.
- The planning tables and their archive/import-export, recycle-bin, and Library-JSON
  references are removed, so backups and exports no longer carry plan history.
