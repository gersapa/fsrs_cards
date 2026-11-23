---
title: "0097 — Use fsrs-full for scheduling and preset optimization"
summary: "The scheduler came from fsrs-core (a py-fsrs wrapper) and the preset optimizer from an application-owned adapter over fsrs-rs-python. The two implementations…"
status: "Accepted"
date: "2026-11-07"
---

# 0097 — Use fsrs-full for scheduling and preset optimization

- **Status:** Accepted
- **Date:** 2026-11-07
- **Amended by:** ADR 0172 (exam planning retired)
- **Related:** ADR 0005 (fsrs-core boundary), ADR 0006 (exam_revision boundary),
  `docs/architecture/scheduling.md`.

## Context

The scheduler came from `fsrs-core` (a py-fsrs wrapper) and the preset optimizer from an
application-owned adapter over `fsrs-rs-python`. The two implementations lived in different
projects and could drift: the scheduler evolved in one repository while the optimizer was
pinned to a separate crate and package version. The adapter also created rebuild and
packaging work at every scheduler change.

`fsrs-full` replaces both. It implements the complete FSRS-6 state machine **and** the
parameter optimizer in one Rust crate, tested by one parity suite against the same
references. It keeps the import package name and the public surface the app uses
(`fsrs_core`, `PyFsrsEngine`, domain DTOs, ports), so scheduling call sites do not change.
It adds `fsrs_core.adapters.fsrs.optimizer.RustOptimizer` and
`fsrs_core.application.optimizer_service.OptimizerService`, which reproduce the previous
400/1,000-review thresholds, the "30 days and twice the reviews" due rule, and the
skip messages. `py-fsrs` becomes a development-only dependency for parity tests.

## Decision

1. `apps/api` depends on `fsrs-full` (editable path `../../../Kuremo/fsrs-full`) and no
   longer on `fsrs-core` or `fsrs-rs-python`.
2. The app deletes `infrastructure/fsrs_adapter/optimizer.py`. `ContentService` receives a
   `fsrs_core.ports.optimizer.ParameterOptimizer` from the composition root and calls
   `RustOptimizer.optimize`. The returned `OptimizationFit` supplies the parameters, review
   and card counts, and duration.
3. The app never imports `fsrs_core._native` or py-fsrs. The native extension stays inside
   `fsrs-full`'s adapter, enforced by the architecture import test.
4. `optimization_overview` keeps its SQL counts and maps them with the same thresholds and
   due rule the library publishes; the fit itself is always the library's.
5. Packaging changes with the dependency: the PyInstaller spec collects the native
   extension, and the hosted Dockerfile compiles the wheel in a Rust builder stage.

## Consequences

- One version, one parity suite, and one release cadence govern scheduling and
  optimization. Optimizing still never schedules or persists; applying a fit remains the
  content service's decision.
- The scheduler implementation changes from py-fsrs to Rust behind the same port. Stored
  cards and review logs are unchanged; the schema, study-day semantics, and due policy stay
  in Python.
- `uv sync`, desktop builds, and the hosted image now compile a native extension, so the
  local and CI toolchains need Rust (1.77+, pinned 1.97.0 by the sibling).
- CI repository variables become `FSRS_FULL_REPOSITORY` / `FSRS_FULL_REF`; the sibling is
  checked out at `Kuremo/fsrs-full`.
- Tests and documentation that described a py-fsrs adapter or an app-owned optimizer are
  updated; historical ADRs and migrations keep their original wording.
