---
title: "Importance tiers: fsrs-full boundary handoff"
summary: "The app replaced card priority with importance tiers a/b/c. fsrs-full confirmed the queue policy stays app-owned and no fsrs_core API or dependency change is required."
status: "Archived"
date: "2026-11-24"
---

# Importance tiers: fsrs-full boundary handoff

- **Archived:** 2026-12-06

> **Status note (2026-11-26):** the app side was delivered on 2026-11-24; this handoff remained open only for sibling-owner acknowledgement.
>
> **Status note (2026-12-06):** closed after fsrs-full acknowledgement; see Resolution. No sibling code was changed.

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

## Resolution (2026-12-06)

fsrs-full confirmed both requests against 0.4.1 (clean tree at `5569d4a`):

- **The session queue policy remains app-owned.** `QueueItem` carries only `card`,
  `preset_id`, `bucket`, and `due` (`src/fsrs_core/domain/dto.py:61`); there is no priority
  or importance field. `QueueService.get_queue` and `next_card` accept an optional
  caller-supplied `QueuePolicy` and default to `DueFirstPolicy`, which orders by bucket,
  due time, and card ID (`application/queue_service.py:181-226`,
  `application/queue_policy.py`). The app continues to order and cap candidates before
  calling `ReviewService`.
- **No `fsrs_core` API or dependency change is needed.** The app's
  `fsrs-full>=0.4.1,<0.5` pin remains valid at 0.4.1. `fsrs_core` has no `user_priority` or
  `importance` input; `user_priority` belongs to the exam-optimizer snapshot, and
  `ReviewService` receives the review and retention scalar, not a tier.
- The `queue_policy.py` docstring’s “priority/randomization plug in here later” refers to
  caller-supplied policy implementations, not to an fsrs_core priority input.
  `docs/architecture.md` already assigns priority and queue-order randomization to the
  consuming Planning and Session modules.

## Boundary

This is a handoff only. No change was made to `fsrs-full` or to the
`fsrs-exam-optimizer` repository from this session.
