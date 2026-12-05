---
title: "0238 — Staged progress contracts and simulator cancellation"
summary: "Progress payloads carry structured stage and overall fields, one shared segmented bar shows stage position, and simulator jobs gain an idempotent cancel that cannot become a failure."
status: "Accepted"
date: "2026-12-05"
---

# 0238 — Staged progress contracts and simulator cancellation

- **Status:** Accepted
- **Date:** 2026-12-05
- **Related:** ADR 0225 (Revision Simulator sources), ADR 0226 (saved defaults), ADR
  0237 (follow-up scoring depth), ADR 0008 (OpenAPI snapshot and generated client)

## Context

The Revision Simulator exposed only the worker's current stage (`completed` and `total`)
and free-text phase names. A user could see movement inside a stage but had no position
across the strategy sequence. Import/export used one bar whose unit switched between
upload bytes, read sections, media items, and records, so the same bar silently changed
meaning. Both surfaces also lacked a reliable ETA, a stall signal, a completion summary,
and a way to stop a simulator run.

Structured stage data already existed inside the workers but was dropped at the service
boundary: the simulator discarded `unit`, `current_done`, and `current_total`, and the
transfer registry had no stage identity or cross-stage record total.

## Decision

1. **Structured progress fields are the contract.** Simulator jobs expose a stage plan
   (`stages`), the current `stage`, and an `overall` object counting strategies. Transfer
   snapshots expose `stage`, `stage_index`, `stage_count`, `unit`, `overall_processed`,
   and `overall_unit`. Clients must not infer stages by parsing phase text.
2. **The overall measure is stage/segment position, never a fabricated global
   percentage.** Simulator segments count strategies; import overall counts imported
   records. Media and section counts stay in their own stage denominators.
3. **One shared presentation.** `apps/workbench/src/shell/progress/` owns the pure model
   and the `StagedProgress` component: a segmented overall bar plus a detailed
   current-stage bar with count, ticker, throughput, ETA, stall text, and cancel slot.
   Panels supply a view model; they do not build competing bars.
4. **Simulator segment sizing is runtime hybrid.** One segment per forward strategy is
   sized by each strategy's nominal planned work when every weight is computable,
   otherwise all segments share equal width. Sizing is fixed when the plan is emitted, so
   segments never resize mid-run. Backward runs expose one stage, which degrades to the
   stage bar alone.
5. **ETA and stall are client-side heuristics.** Throughput uses a short sample window
   for the current stage. A stall is “still working — no progress for N seconds”, never
   “stuck”, and never triggers cancellation. Synthetic uploads with no server heartbeat
   do not report stalls.
6. **Simulator cancellation is explicit and idempotent.** `POST
   /v1/revision-simulations/{job_id}/cancel` marks the job `cancelled`, terminates the
   worker, and cannot be overwritten by a later failure. Cancelling a terminal job
   returns it unchanged. `JobStatus` gains `cancelled`.
7. **Transfer gains the missing progress feeds.** `.fszc` export accepts a progress id
   and reports reading, media, and writing stages; split-set commit polls a progress id.
   The save stage remains client-side and follows bytes written.
8. **Accessibility is part of the component.** The two bars have distinct accessible
   names, indeterminate bars omit `aria-valuenow`, exactly one throttled live region
   announces changes, and reduced motion disables transitions and the indeterminate
   march.

## Consequences

- The OpenAPI snapshot and generated client change: `RevisionSimulationJobOut` gains
  `stages`, `stage`, `overall`, and `cancel_requested`; `FszcProgressOut` gains the stage
  fields and a `writing` phase; `FszcExportRequest` gains `progress_id`. New fields have
  defaults, so older payloads still render through the phase fallback.
- No database, schema, or migration change. Jobs and progress entries remain in-process.
- The simulator’s overall bar intentionally has no global work-unit percentage: work
  units, policies, and candidates are not comparable. Planned-work widths are estimates;
  a cached strategy can finish a segment early without invalidating the segment state.
- Archive imports whose `notes` phase advances in one step fill the record segment at the
  end; the stage bar carries section and media progress in the meantime.
