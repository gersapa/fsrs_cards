---
title: "Importance tiers: fsrs-full boundary handoff"
summary: "The app replaces card priority with importance tiers a/b/c. Scheduling is unchanged and user_priority stays scope metadata. Confirm the queue policy is app-owned and no fsrs_core API change is needed."
status: "Open"
date: "2026-11-24"
---

# Importance tiers: fsrs-full boundary handoff

> **Status note (2026-11-26):** the app side was delivered on 2026-11-24; this handoff remains open only for sibling-owner acknowledgement.

## What changed in the app

- Card priority 1–5 is replaced by three app-owned importance tiers: **a = Vital (9.0)**,
  **b = High-Yield (5.0)**, **c = Testable (2.0)**. Values and labels are global per user
  and editable; storage is integer tenths 1–99.
- Resolution is explicit card tier > explicit note tier > c. `notes.importance` and
  `card_importance` hold the tiers. The deck/subtree default tier introduced by ADR 0205
  was removed by ADR 0206; there is no deck importance source.
- The Browser bulk menu sets note importance (all sibling cards inherit) or card
  importance (selected cards override, the default action); that is app UI only.
- `decks.priority_weight` is renamed `decks.branch_importance_tenths` on the same
  10–99 tenths (1.0–9.9) scale (default 50, neutral). In a single-deck scope the ordering weight is
  `card value × branch / 50`; multi-deck and filtered scopes use the card value alone.
- Importance is ordering/allocation metadata only. It never writes `due`, stability,
  difficulty, retention, intervals, daily limits, review logs, or FSRS parameters, and
  never triggers a reschedule. The browser projection stores tiers and sources.

## What did not change

- **No sibling code was changed.** This session did not edit, commit, or push in
  `fsrs-full`.
- `fsrs_core` scheduling, the 21 weights, the preset optimizer, the persistence ports, and
  the review-log contract are unchanged.
- The app still submits reviews only through `ReviewService` and passes the resolved
  retention scalar and the existing `user_priority` snapshot field as before.

## What the app passes to the scheduler

- `user_priority` in the exam-optimizer snapshot now carries the resolved importance tier
  as **1–3** (a=1, b=2, c=3). The app treats it as scope metadata only; it is not an FSRS
  input and does not change queue policy or scheduling.
- The app-facing exam-plan action field is renamed `plan_order`, but the optimizer
  contract keeps `priority`/`user_priority`. The adapter maps between them.

## Request to the fsrs-full owners

- Please confirm that the session **queue policy remains app-owned**: `fsrs_core` does not
  gain an importance/priority input, and the app continues to order and cap candidates
  before calling `ReviewService`.
- Please confirm that **no `fsrs_core` API or dependency change is needed** for this
  rename and that the existing pinned revision remains valid.

## Boundary

This is a handoff only. No change was made to `fsrs-full` or to the
`fsrs-exam-optimizer` repository from this session.
