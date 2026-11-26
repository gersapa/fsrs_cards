---
title: "0209 — Exact precomputed statistics projections"
summary: "Schema 59 adds a derived per-user review-bucket table maintained with the review log, so statistics no longer scan the raw log at scale while staying byte-for-byte equal."
status: "Accepted"
date: "2026-11-26"
---

# 0209 — Exact precomputed statistics projections

- **Status:** Accepted
- **Date:** 2026-11-26
- **Related:** ADR 0120 (desktop schema/revision check), ADR 0180 (review-log
  append order), the audit decision register D-34.

## Context

The Overview and graphics screens loaded the user's review log into Python and
rescanned it for every section. Even after the 12-month default and the
generation-keyed Overview cache (D-32), a million-review library still paid a
large read on first open and after every commit. The numbers are exact
functions of the append-only log, and the same dimensions recur across the
sections: study day, rating, state before, elapsed age, and local hour.

## Decision

- **Schema 59 / migration `0061_statistics_projections`** adds
  `statistics_review_buckets`, keyed by
  `(user_id, study_day, local_hour, rating, state_before, elapsed_bucket)` with
  additive `review_count` and `duration_ms_sum`. The migration backfills from
  `review_logs` in bounded keyset batches and its downgrade drops the table;
  both round-trip.
- **Bounded elapsed dimension.** The table stores three elapsed values — 0,
  young (1–20 days), and mature (21+ days, `MATURE_THRESHOLD_DAYS`) — because
  those are the only distinctions the report makes. Retention and answer-button
  categories map directly onto them.
- **Stored time is authoritative.** `study_day` and `utc_offset_minutes` are
  read exactly as the log wrote them, so a timezone or day-start change never
  rewrites where old history lands. `local_hour` is derived once from those
  stored values.
- **Transactional maintenance.** A review append increments the bucket in the
  same unit of work as the log insert; undo decrements it and removes an empty
  bucket. Import/restore and permanent history purge rebuild the affected user
  from `review_logs` inside the same transaction, in bounded batches.
- **Reads use the projection only where its dimensions are sufficient.** The
  unscoped Overview and the graphics daily, calendar, reviews, retention,
  hourly, and answer-button sections read buckets. Deck- and query-scoped
  requests need per-card filtering and keep the raw-log path. Card-derived
  sections (counts, distributions, future due, added) never used the log.
- **Soft-deleted content falls back to the raw path.** The raw statistics path
  hides reviews whose note, card binding, or template is in the Recycle Bin,
  while the projection counts every stored log. While the user has soft-deleted
  content, requests use the raw path; restoring it brings the projection back
  into agreement without a rebuild, and purging recomputes it. This keeps the
  output exactly equal to the raw-log path in every state.
- **No API change.** Responses and the OpenAPI snapshot are unchanged.

## Consequences

- First open and post-write Overview/statistics reads touch a table with one row
  per distinct dimension tuple instead of one row per review.
- The projection is derived data and never exported or treated as source. It is
  rebuilt on migration and on every bulk writer; a drift is repaired by
  `rebuild_user`.
- Changing `MATURE_THRESHOLD_DAYS` or the reported category rules requires a
  projection migration that recomputes `elapsed_bucket`.
- Tests compare projection output against the raw-log path over normal reviews,
  again grades, undo, import/restore, and permanent purge, and assert schema 59
  and the migration round-trip.
