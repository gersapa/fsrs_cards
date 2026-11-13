---
title: "0081 — Session recycle bin, soft delete, and permanent purge"
summary: "reviewsessionitems is the only tag carrier that excludes ahead/filtered logs from normal new/review daily allowances (countslotlogs) and from the normal…"
status: "Accepted"
date: "2026-11-05"
---

# 0081 — Session recycle bin, soft delete, and permanent purge

- **Status:** Accepted
- **Date:** 2026-11-05
- **Related:** ADR 0045 (review stream, sets, and sessions), ADR 0018 (daily
  accounting), [Scheduling](../architecture/scheduling.md), [Database](../architecture/database.md).

## Context

Session History had no way to remove a bounded set the learner no longer wanted. A hard
delete is not safe for the whole record:

- `review_session_items` is the only tag carrier that excludes `ahead`/`filtered` logs
  from normal new/review daily allowances (`_count_slot_logs`) and from the `normal`
  statistics bucket.
- `review_logs` are append-only and are the scheduling, optimization, and statistics
  record.
- Deleting the session row is blocked by the item foreign key; deleting the items would
  silently reclassify ahead/filtered work; deleting the logs would break the append-only
  contract and change that day's allowance history.

Ordinary deck review is sessionless, so this decision does not affect the review stream
or a card's FSRS interval. It governs bounded sets only.

## Decision

- Add nullable `review_sessions.deleted_at` (schema 30) and an index on
  `(user_id, deleted_at)`.
- Session History gains **History / Recycle bin** views.
- **Delete** soft-deletes the selected sessions. An `active` set is paused in the same
  transaction so the one-active-session index is released; `paused`, `ended`, and
  `abandoned` keep their status. Item rows and review logs stay.
- Deleted sessions are excluded from normal reads: `get`, `get_active`, the history list,
  review preflight, and the Review paused list. Only the bin list, restore, and purge
  paths read them. The bin read skips reconciliation, so browsing does not mutate a
  deleted session.
- **Restore** clears `deleted_at` without changing status. A deleted active set was
  paused on delete, so a restored paused set is resumable; an ended set stays ended.
- **Permanent delete (purge)** removes the session and its item rows, but never the
  review logs. Because the item tags disappear, that session's ahead/filtered logs count
  as normal for daily allowances and the statistics kind breakdown afterward. The purge
  confirmation states this.
- Deleted sessions are included in Library JSON with `deleted_at`, so a restore preserves
  the bin; library schema version 9. There is no automatic purge and no background
  worker.

## Consequences

- Soft delete is scheduling-neutral: card due dates, intervals, logs, allowance tags,
  statistics, and backups are unchanged. It removes the set from history and prevents
  resume until restored.
- Purge is schedule-neutral for card due dates but changes the daily-allowance and
  kind-breakdown treatment of that session's ahead/filtered logs.
- Deleting does not end a session; it pauses an active one. Ending remains a separate
  terminal action.
- Downgrading past migration 0030 drops `deleted_at`, so deleted sessions reappear in
  history; this is the only data-loss direction.
- Session history remains a planning/audit layer, not a scheduling input; review logs and
  the card state still drive FSRS.
