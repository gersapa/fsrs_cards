---
title: "0142 — Review-log storage compaction"
summary: "Compact review-log timestamps, study days, and retention codes and merge the daily-statistics indexes without losing logged information."
status: "Accepted"
date: "2026-11-13"
---

# 0142 — Review-log storage compaction

- **Status:** Accepted
- **Date:** 2026-11-13
- **Related:** ADR 0018 (daily accounting), ADR 0045 (review sessions), ADR 0120
  (startup maintenance).

## Context

`review_logs` is append-only and grows by one row per review. At 400 reviews/day it adds
146,000 rows/year. The Slice 0 harness measured **848.12 bytes/log = 123.83 MB/year** on a
deterministic 146,000-log schema-42 fixture: 315.84 B in the table and 532.28 B in six
index structures. The table was 37% of the cost; indexes were 63%.

The goal is to reduce that growth without losing any logged information or changing
external behavior. The accepted scope is the local encoding plus the `log_id` UUID in a
later slice; a library-wide UUID migration is a separate program.

## Decision

- Store `review_time` and `created_at` as 64-bit UTC epoch microseconds on SQLite. The
  logical value remains an aware UTC datetime with full microsecond precision; PostgreSQL
  keeps `timestamptz`.
- Store `study_day` as 32-bit days since 1970-01-01 on SQLite. It remains the stored study
  day and is never re-derived from timezone or day-start rules; PostgreSQL keeps `date`.
- Store `retention_source` as a one-byte `card|deck|preset` code on both dialects. The
  mapper still exposes the existing strings.
- Keep `parameters_hash` as text. It is an arbitrary string in the interchange format;
  hex-decoding or truncating it would lose information. Keep all stability, difficulty,
  and desired-retention floats at 64 bits; measured values are not f32-exact.
- Keep `created_at` independent of `review_time` and keep `scheduled_interval_days`.
- Merge the two daily-statistics indexes into one
  `(user_id, preset_id, study_day, state_before, rating)` index. Keep the
  `(user_id, card_id, review_time)` history index, the primary key, both unique
  constraints, and every foreign key.
- Migrate SQLite with a copy-swap that converts and verifies every logical value before
  dropping the old table, then checks `PRAGMA foreign_key_check`. PostgreSQL changes only
  the retention column type and the indexes.
- Bump the main schema from 42 to **43** and the Alembic head to
  `0045_review_log_compact`.
- Reject float32 storage, whole-percent retention quantization, dropping the history
  index, dropping `created_at` or `scheduled_interval_days`, and running `VACUUM` inside a
  migration.
- Defer the `log_id` 16-byte BLOB to a separate slice. A library-wide UUID key-graph
  conversion is out of scope and needs its own ADR.
- Gate each slice on the read-only benchmark: size ≤679 B/log, table ≤285 B/log, annual
  ≤99 MB, and query p95 within the approved ceilings and `1.2× baseline + 1 ms`.

## Consequences

- The measured schema-43 fixture is **676.06 bytes/log = 98.71 MB/year** (table 271.68 B,
  indexes 404.38 B), a **20.3% reduction** from 848.12 B/log and 123.83 MB/year. The
  measured query gates pass: daily counts and retention grouping remain sub-millisecond,
  the 30-day user window is 118 ms, and the 500-card browser aggregate is 1.92 s.
- Every logical value is unchanged; the migration and downgrade preserve microseconds,
  stored study days, retention strings, arbitrary hashes, nullable fields, and 64-bit
  floats. Existing schema-42 libraries receive a pre-migration backup.
- Current readers tolerate legacy schema-42 TEXT/DATE/string review logs through tolerant
  result processors and explicit aggregate types, so historical migrations and restored
  backups remain readable.
- The schema is a public contract: an older app refuses a schema-43 library. The
  downgrade restores schema 42 and the old index shape.
- The remaining `log_id` UUID conversion is deliberately deferred. It is the only
  UUID-scope change that can be contained to `review_logs`, `review_session_items`, and
  `card_presentations`; all other UUID columns remain text on SQLite.
- Physical file shrink is not part of this decision. Compaction stops future growth;
  reclaiming free pages is a separate maintenance action.
