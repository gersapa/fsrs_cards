---
title: "0177 — Advisory plan staleness from the app source fingerprint"
summary: "Store the app's content fingerprint with each plan and report staleness when the current card/preset/settings/scope fingerprint differs; the user replans explicitly, never automatically."
status: "Accepted"
date: "2026-11-23"
---

# 0177 — Advisory plan staleness from the app source fingerprint

- **Status:** Accepted
- **Date:** 2026-11-23
- **Related:** ADR 0175 (advisory plan store and pane), ADR 0176 (manual rolling replan),
  ADR 0019 (statistics and plan staleness, amended by ADR 0172)

## Context

A plan is a forecast. It becomes stale when the card scope it was built from changes: a
review, preset edit, retention change, suspension/burial, tag/deck change, setting change,
or a different selected scope. The old `exam_revision` store tracked staleness; the new
app-owned store did not.

The optimizer's `MemorySnapshot.fingerprint()` includes the snapshot ID and creation
instant, so two snapshots of identical data produce different values. It is the right
fingerprint for the rolling-ledger identity check, but not for comparing a plan against the
current library later.

## Decision

- The app-owned snapshot adapter computes a stable `source_fingerprint` over the content
  that affects planning: scope, settings, preset versions, and every card's identity,
  version, state, step, stability, difficulty, due/last review, reps/lapses, deck, tags,
  effective retention, priority, suspension, and burial.
- Persist that source fingerprint in `exam_plans.snapshot_fingerprint`. The library's own
  fingerprint remains available in the result provenance.
- On `GET /v1/exam-plans/latest` and `GET /v1/exam-plans/{id}`, rebuild the snapshot with
  the plan's stored scope and compare source fingerprints. Return `stale` and
  `stale_reason = "snapshot_changed"` when they differ.
- The pane shows a stale banner. Replan or rolling replan creates a fresh plan; no
  automatic replan, queue change, or silent rewrite.
- No schema change: the existing fingerprint column now holds the stable app fingerprint.

## Consequences

- Any content change that can alter the forecast marks the plan stale; a time passing by
  itself does not.
- Reading the latest plan rebuilds the current snapshot to compare; this is a read-only
  cost proportional to the plan scope.
- The user always makes the replan decision; a stale plan remains visible and usable until
  replaced.
