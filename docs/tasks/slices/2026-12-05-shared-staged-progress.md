---
title: "Shared staged progress for simulation and transfer"
summary: "The Revision Simulator and import/export use one segmented overall bar plus a detailed stage bar, with structured progress fields, ETA, stall text, completion summaries, and simulator cancel."
status: "Delivered"
date: "2026-12-05"
adrs: "0238"
---

# Shared staged progress for simulation and transfer

## Objective

Give both long-running surfaces a global position and an honest current-stage detail. The
Revision Simulator previously showed only the worker's current stage; import/export showed
one bar whose unit switched between bytes, sections, media, and records. The slice adds a
shared segmented-overall-plus-stage presentation, structured progress contracts, ETA and
stall feedback, a completion summary, simulator cancel, split-set commit progress, and
`.fszc` export build progress.

## Changes

- **Shared model and component:** `apps/workbench/src/shell/progress/stageProgress.ts`
  holds the pure stage/segment model, monotonic helpers, sampling/throughput, stall
  assessment, completion summaries, and live-message throttling.
  `StagedProgress.tsx` and its CSS module render the segmented overall bar, the stage bar,
  one live region, and the optional cancel slot with tokenised colours and reduced-motion
  handling.
- **Simulator contract:** the worker reports `unit`, `current_done`, `current_total`, and a
  structured `stage`; the runner emits a one-time `stage_plan` with one segment per forward
  strategy, sized from nominal planned work when every weight is computable and equally
  otherwise. The service exposes `stages`, `stage`, and `overall`; `JobStatus` gains
  `cancelled`; `POST /v1/revision-simulations/{job_id}/cancel` is idempotent and cannot be
  overwritten by a later failure.
- **Simulator UI:** `simulatorProgress.ts` maps the job to the shared view. The panel
  samples the current stage, shows ETA/stall, handles cancelled jobs, and offers **Cancel
  simulation**. Backward runs expose one stage, so only the detailed bar appears.
- **Transfer contract:** `ProgressSnapshot` and `FszcProgressOut` carry `stage`,
  `stage_index`, `stage_count`, `unit`, `overall_processed`, and `overall_unit`. The
  registry accepts an ordered stage table and tracks records only for the declared records
  stage, so media and sections never enter the record total. `.fsz`/`.fszd` export stages
  are reading, media, and writing; `.fszc` export gains a progress id and the same stages.
- **Transfer UI:** `transferProgress.ts` builds the shared view from the polled snapshot
  and a local save/parts stage. `ArchiveProgressBar` becomes a thin adapter and keeps the
  `fsz-progress`, `fsz-progress-bar`, and `fsz-cancel` test ids. Split-set staging shows
  Stage parts, then the commit polls records with a progress id. Exports seed the record
  total from the live summary; the save bar follows bytes written.
- **Cancellation:** split-set commit and `.fszc` export use the progress cancel route
  alongside request abort; simulator cancel stops the worker process.
- **Tests:** new `stageProgress.test.ts`, `simulatorProgress.test.ts`, and
  `transferProgress.test.ts`; backend `test_service_progress.py` and expanded runner,
  progress-registry, simulator API, and `.fszc` export coverage; client tests for the new
  cancel, commit progress id, and `.fszc` export progress calls; Playwright assertions move
  from `n / N` bars to the completion summary.
- **Docs:** `docs/help/transfer.md`, `docs/help/revision-simulator.md`,
  `docs/architecture/workbench.md`, `docs/testing.md`, ADR 0238, and this record.

## Compatibility

- New OpenAPI fields have defaults; older payloads and stored jobs render through the
  phase fallback. The OpenAPI snapshot and generated client were regenerated.
- No database, schema, or migration change.
- The overall bar never shows a fabricated global work-unit percentage. Simulator overall
  progress counts strategies; import overall progress counts records.
- A stalled run is reported as still working; it is never auto-cancelled.

## Verification

- Targeted backend:
  `uv run pytest tests/unit/exam_optimizer tests/unit/revision_simulator
  tests/integration/revision_simulator tests/unit/import_export/test_progress_registry.py
  tests/integration/transfer/test_fszc_progress.py
  tests/integration/transfer/test_fszc_export.py tests/test_openapi_snapshot.py -q`
  — 117 passed.
- Contract: `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`, and
  `pnpm client:test` — 65 client tests passed.
- Workbench: `pnpm workbench:typecheck` clean; `pnpm workbench:test` — 160 files, 1,390
  tests passed; `pnpm workbench:build` succeeded.
- Documentation gate and full `pnpm ci:backend` / `pnpm ci:frontend` are run at the end of
  the slice.

## Follow-ups

- A true whole-run work-unit total remains unavailable by design; strategy segments are the
  honest global unit.
- Archive imports whose `notes` phase advances in one step fill the record segment at the
  end. Emitting incremental note progress would require a change in the archive importer.
- The planned-work widths are estimates; cached strategies can finish a segment early.
