---
title: "0223 — Reset the optimizer and add the Exam activity shell"
summary: "The optimizer library is reset to a blank scaffold; the app retires the live revision-simulation backend and exposes one Exam activity with placeholder Simulator and Scheduler windows."
status: "Accepted"
date: "2026-11-30"
---

# 0223 — Reset the optimizer and add the Exam activity shell

- **Status:** Accepted
- **Date:** 2026-11-30
- **Supersedes (in part):** ADR 0215 (the backend and panel it introduced are retired)
- **Related:** ADR 0172 (retire `exam_revision`), ADR 0174 (read-only adapter)

## Context

The exam planner had been reworked repeatedly without a trusted result. The optimizer
library carried 0.3.0's synthetic revision engine, and the app surfaced only one of its
functions (`run_revision_simulation`) through a child-process adapter.

The user chose to start clean: archive both repos, reset the library to a blank scaffold,
and rebuild the app's exam surface around one **Exam** activity with two windows.

## Decision

1. Reset `fsrs-exam-optimizer` to a minimal package scaffold. The 0.3.0 implementation,
   docs, tests, and scripts are preserved at the `archive/pre-reset-0.3.0` tag and
   `archive/v0.3.0` branch. The public API may break.
2. In `fsrs_cards`, remove the live revision-simulation backend: the
   `revision_simulator` module, the `exam_optimizer` and `revision_simulator`
   infrastructure packages, the `--revision-job` desktop dispatch, the
   `/v1/revision-simulations` routes, and the generated client types.
3. Replace the `revisionSimulator` rail activity with `exam`. Its contextual sidebar lists
   two windows, **Revision Simulator** and **Revision Scheduler**; selecting Exam opens the
   Simulator by default. The `revision-simulator` panel type is retained and a
   `revision-scheduler` panel type is added. Both render shell-only placeholders.
4. Migrate persisted layouts from v11 to v12 by renaming the activity; panel entries and the
   Dockview tree are preserved.
5. The Revision Scheduler contract is designed with the user before any backend is wired.

## Consequences

- The app boots without importing `fsrs_exam_optimizer`; the unused dependency stays
  declared for the next slice.
- No revision simulation can run until the new library API exists.
- `docs/help/revision-simulator.md` is rewritten for the Exam surface.
