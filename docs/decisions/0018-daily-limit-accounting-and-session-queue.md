---
title: "0018 — Daily-limit accounting and the session queue"
summary: "fsrs-core derives daily allowances from review logs and claims slots inside ReviewService.submit. Ahead/filtered reviews must not consume the normal review or…"
status: "Accepted"
date: "2026-10-31"
---

# 0018 — Daily-limit accounting and the session queue

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

`fsrs-core` derives daily allowances from review logs and claims slots inside
`ReviewService.submit`. Ahead/filtered reviews must not consume the normal review or
new-card allowance, yet they are real logs. `QueueService` cannot filter by log kind, and
its `QueuePolicy` only reorders items after caps are applied.

## Decision

- **Do not use `QueueService.get_counts`/`get_queue` for session composition.** Build a
  custom `SessionQueueService` from `CardRepository.list_due_cards`/`list_new_cards` and
  `ReviewLogRepository.list_for_user`, excluding items whose `source_kind` is
  `ahead`/`filtered`.
- Keep `count_reviews` and `count_new_introduced` faithful to the store contract. Do not
  change their semantics in the adapter.
- The SQLite adapter’s `claim_daily_slot` counts matching logs **excluding logs tagged
  `ahead`/`filtered`** for normal/weighted submissions, atomically inside
  `BEGIN IMMEDIATE`. The contract suite has no tags and passes unchanged. A
  `user_day_counters` implementation is an alternative but needs a rebuild/import-export
  story; it is not the primary choice.
- Ahead/filtered submissions use a session-scoped wrapper around the
  **`UnitOfWorkFactory`** whose `claim_daily_slot` returns true without incrementing. The
  wrapper forwards `cards`, `review_logs`, `presets`, `settings`, `__enter__`, `__exit__`,
  `commit`, and `rollback`. Normal/weighted sessions use the unmodified factory.
- Tagging is idempotent and crash-safe: pre-generate `review_log_id`, insert a `pending`
  session item keyed by it, submit, then confirm the item. The idempotent retry path in
  `ReviewService.submit` returns before commit, so a commit-only tag write is not enough.
- Ahead/filtered logs still count in statistics, reschedule replay, and exam capacity
  evidence. The kind breakdown is app-side (ADR 0019).
- `StatsService` may be used for combined totals; it cannot filter by session kind.

## Consequences

- The custom queue must reproduce due/new selection, per-preset limits, category order,
  priority, randomization, weighted allocation, and ahead/filtered inclusion.
- Tests must prove allowance is unaffected at the **claim** level, not just in the queue,
  and that idempotent retries preserve the tag.
- The tag-aware claim is an app-level extension of the fsrs-core contract; document it in
  the adapter and keep the contract suite green.
