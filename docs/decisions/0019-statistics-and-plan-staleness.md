---
title: "0019 — Statistics, plan staleness, and notifications"
summary: "Ahead and filtered reviews are real work and belong in statistics, but the learner also needs to see them separately. An active exam plan can be invalidated by…"
status: "Accepted"
date: "2026-10-31"
---

# 0019 — Statistics, plan staleness, and notifications

- **Status:** Accepted
- **Date:** 2026-10-31
- **Amended by:** ADR 0172 (exam planning retired)

## Context

Ahead and filtered reviews are real work and belong in statistics, but the learner also
needs to see them separately. An active exam plan can be invalidated by reviews outside the
plan, and the app must not silently rewrite the plan.

## Decision

- Statistics show **combined totals plus a breakdown/filter by session `source_kind`**.
  `StatsService` supplies combined aggregates; the breakdown is app-owned SQL over
  `review_session_items`, indexed by `(user_id, source_kind, study_day)`.
- Retention-source breakdown is limited to card/deck/preset because `fsrs-core` has no
  group/session source; use app metadata where accurate provenance is needed.
- `exam_revision` capacity and completion see all REVIEW-state logs, including
  ahead/filtered. The kind breakdown is an app report, not a planner input.
- **Plan staleness predicate:** a filtered item always marks the active plan stale; an
  ahead item marks it stale when the card is outside the plan scope or its `original_due`
  day differs from the planned day. Do not rely on `unplanned_logs`: an early review of a
  planned card is classified as “replaced,” not “unplanned.”
- Planning tables store `stale_at`, `stale_reason`, and `stale_resolution`
  (`replan`/`continue`). The app notifies the user after a stale-triggering review; the user
  chooses replan or continue. The plan remains marked stale until replanned. No automatic
  replan.
- Exam priority vs user priority remains a separate, pending ADR. The current default
  recommendation is plan-first: the plan selects cards/days, user priority orders within a
  day and fills spare capacity.

## Consequences

- The planning slice depends on the staleness predicate and columns.
- The notification is a UI event; no background job rewrites the plan.
- Statistics filters must make ahead/filtered inclusion visible so totals are not
  mistaken for normal-schedule performance.
