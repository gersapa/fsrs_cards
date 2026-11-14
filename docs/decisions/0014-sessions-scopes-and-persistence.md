---
title: "0014 — Sessions, scopes, and persistence"
summary: "A review session is not a deck. It is a scope (deck/subdeck, tag, saved filter, explicit selection) plus settings and an ordered working set. Sessions must…"
status: "Accepted"
date: "2026-10-31"
---

# 0014 — Sessions, scopes, and persistence

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

A review session is not a deck. It is a scope (deck/subdeck, tag, saved filter, explicit
selection) plus settings and an ordered working set. Sessions must persist enough state
to survive a restart, tag review logs, and support statistics.

## Decision

- A session has:
  - `mode`: `normal`, `weighted`, or `filtered`;
  - `allow_ahead` flag;
  - versioned `scope_json` (the filter/scope definition);
  - `settings_json` (category order, within-category order, randomization mode/quota,
    seed, target count, temporary retention override, weighted profile reference);
  - `target_count`, `coverage_json`, `queue_as_of`, `status`, `ended_reason`, timestamps.
- A session item records `source_kind` (`normal`/`weighted`/`ahead`/`filtered`),
  `status` (`planned`/`reviewed`/`skipped`), nullable `log_id` (unique when present),
  `card_id`, `ordinal`, `original_due`, and `study_day`.
- One active session per user is enforced by a partial unique index on
  `(user_id) WHERE status = 'active'`. Statuses are `active`, `paused`, `ended`,
  `abandoned`.
- Starting a filtered session ends the current session as `abandoned`; already-reviewed
  items remain saved. “Restore” applies only to an app restart with an active session and
  recomputes the remaining queue from the stored scope, seed, and `queue_as_of`.
- Scopes support both **dynamic** saved filters and **snapshot** groups. Snapshot
  membership is immutable until explicitly refreshed. Filtered sessions, dynamic groups,
  and “save this filter as a group” share one versioned filter grammar.
- Session profiles store reusable ordering/randomization settings; weights have their own
  reusable profiles (ADR 0015).
- Session history is internal with filters; user-facing naming is deferred.

## Consequences

- Unreviewed items must be represented (`planned` rows) or recomputed deterministically;
  the data model supports both.
- The one-active-session rule needs a migration test for the partial unique index.
- Session items are the join point for daily-limit exclusion and statistics breakdowns.
