---
title: "Advisory plan staleness"
summary: "Store a stable content fingerprint with each plan and report stale plans when the current cards, presets, settings, or scope differ; the user replans explicitly."
status: "Delivered"
date: "2026-11-23"
adrs: "0177"
schema: "49"
---

# Advisory plan staleness

## Objective

Tell the learner when an advisory exam plan no longer matches the library it was built from,
without automatically rewriting the plan or changing scheduling state.

## Changes

- Extended the app snapshot `source_fingerprint` to cover card identity/version/state/S-D/
  due/last review/reps/lapses/deck/tags/effective retention/priority/suspension/burial,
  preset versions, settings, and scope.
- Stored that stable fingerprint in `exam_plans.snapshot_fingerprint` (no schema change).
- `GET /v1/exam-plans/latest` and `GET /v1/exam-plans/{id}` rebuild the plan-scope snapshot
  and return `stale` / `stale_reason = "snapshot_changed"` when it differs.
- The Exam planner pane shows a stale banner; replan or rolling replan refreshes it.
- The library's own snapshot fingerprint remains in result provenance for the ledger check.

## Not in this slice

- No automatic replan, queue change, Study Mode activation, or live budget authority.
- No schema migration; the existing fingerprint column changes meaning from the library
  fingerprint to the stable app fingerprint.

## Verification

- API test: create a plan, submit a review, `GET latest` reports stale; rolling replan
  produces a fresh non-stale plan.
- `pnpm ci:backend`: ruff and mypy clean; **1251 passed, 7 skipped**.
- `pnpm ci:frontend`: passed.
- Docs/help/ownership/import gates passed; desktop smoke at schema 49.
