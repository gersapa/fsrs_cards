---
title: "Importance tiers: fsrs-exam-optimizer boundary handoff"
summary: "The app passes importance tiers 1–3 in user_priority as existing tiering metadata, and renames app-facing plan actions to plan_order. No optimizer contract change is requested."
status: "Archived"
date: "2026-11-24"
---

# Importance tiers: fsrs-exam-optimizer boundary handoff

- **Archived:** 2026-12-06

> **Status note (2026-11-26):** the app side was delivered on 2026-11-24; this handoff
> remained open only for sibling-owner acknowledgement.
>
> **Status note (2026-12-06):** closed after fsrs-exam-optimizer acknowledgement; see
> Resolution. No sibling code was changed.

## What changed in the app

- Card priority 1–5 is replaced by three app-owned importance tiers: **a = Vital (9.0)**,
  **b = High-Yield (5.0)**, **c = Testable (2.0)**. Resolution is card tier > note tier > c;
  the deck/subtree default tier was removed (ADR 0206).
- The Browser bulk menu sets note importance (all sibling cards inherit) or card
  importance (selected cards override, the default action); that is app UI only.
- `decks.priority_weight` is renamed `decks.branch_importance_tenths` (10–99 tenths,
  i.e. 1.0–9.9,
  default 50). It composes with the card value only in single-deck scopes; multi-deck and
  filtered scopes use the card value alone. This remains ordering-only.
- The app's exam-plan response and UI now call the action ordering field **`plan_order`**
  instead of `priority`. A plan stored by an older app version still loads: the app reads
  `priority` when `plan_order` is absent.
- The read-only adapter continues to read the sibling's `priority` field and maps it to
  `plan_order` for the app. The app makes no optimizer call with `plan_order`.

## What the app passes to the optimizer

- The snapshot field **`user_priority` now carries the resolved importance tier as 1–3**
  (a=1, b=2, c=3). It is unchanged in shape and is the optimizer's **existing tiering
  metadata**. The app does not ask the optimizer to add importance weighting beyond that
  existing tiering, and no plan objective, weight, parameter, or policy changes.
- The fingerprint changes because the snapshot's `user_priority` values change and the
  browser projection source is `importance_tier`; that is expected and stale plans replan
  normally.

## What did not change

- **No sibling code was changed.** This session did not edit, commit, or push in
  `fsrs-exam-optimizer`.
- The optimizer's `user_priority` tier input, request/response shapes, `greedy_v2` engine,
  grade-model selection, and calibration artifacts are unchanged.

## Request to the fsrs-exam-optimizer owners

- Please confirm that **no optimizer contract change is requested or required** for this
  app-side rename, and that passing tier 1–3 in `user_priority` is acceptable as existing
  tiering metadata.
- If importance should become a weighted optimizer objective, that is a separate ADR and
  a separate sibling change; it is explicitly out of scope here.

## Resolution (2026-12-06)

The fsrs-exam-optimizer owners reviewed this handoff and confirmed that no optimizer
contract change is required; `user_priority` 1–3 is the optimizer's existing tiering input.

- `CardMemoryState.user_priority` accepts the tier (`src/revision_planner/models.py:243`);
  the planner maps it to tiers and requires 1–3 (`orchestrator.py:327-330`).
  `docs/INTEGRATION.md:30` documents "`user_priority` 1–3 for tiering."
- The optimizer has no active `priority` contract; `PlannedAction.priority` is an
  unexported legacy model with no active constructor (`models.py:1089`). There is no
  `plan_order` in the optimizer.
- No optimizer objective, weight, parameter, or policy changed. Passing tiers 1–3 is the
  intended tier input, not opaque metadata.

## Boundary

This is a handoff only. No change was made to `fsrs-exam-optimizer` or to `fsrs-full`
from this session.
