---
title: "0144 — Review-log identifier BLOBs"
summary: "Store review-log identifiers as 16-byte SQLite BLOBs across the three connected tables, with exact migration, downgrade, and ordering checks."
status: "Accepted"
date: "2026-11-13"
---

# 0144 — Review-log identifier BLOBs

- **Status:** Accepted
- **Date:** 2026-11-13
- **Related:** ADR 0142 (review-log storage compaction).

## Context

After the schema-43 compaction, `review_logs.log_id` is still a 32-character hex string on
SQLite and contributes 32 bytes to the table plus every index that carries it. Only three
tables carry this identifier:

- `review_logs.log_id` (primary key and `(user_id, log_id)` unique target)
- `review_session_items.log_id` (nullable FK and `(user_id, log_id)` unique target)
- `card_presentations.review_log_id` (nullable FK and `(user_id, review_log_id)` unique
  target)

Changing `review_logs.log_id` alone would break SQLite FK and unique matching because BLOB
and TEXT values compare as unequal. The three-table closure is the minimum realizable scope.

## Decision

- Add `UuidBlob`: 16-byte `LargeBinary(16)` on SQLite and native UUID on PostgreSQL. It binds
  UUIDs to bytes on SQLite and returns them unchanged on PostgreSQL; legacy text values are
  still accepted on read.
- Change `review_logs.log_id`, `review_session_items.log_id`, and
  `card_presentations.review_log_id`, keeping every primary key, unique constraint, and
  foreign key.
- Migrate SQLite with a copy-swap for each table, converting text to BLOB and verifying every
  logical value before publishing. The migration audits that all stored ids are canonical
  lowercase 32-character hex, preserves NULL child ids, recreates every explicit index, and
  ends with an empty `PRAGMA foreign_key_check`.
- Downgrade converts BLOBs back to canonical hex text and restores schema 43.
- PostgreSQL needs no data change; it uses native UUIDs and only bumps the schema version.
- Do not convert any other UUID column. A library-wide UUID change remains a separate
  program.
- Bump the main schema from 43 to **44** and the Alembic head to
  `0046_review_log_id_blob`.

## Consequences

- The measured schema-44 fixture is **619.79 bytes/log = 90.49 MB/year** at 400
  reviews/day (table 251.48 B, indexes 368.30 B). That is **26.9% below** the schema-42
  baseline of 848.12 B/log and **8.3% below** schema 43, with all approved query gates
  passing; the 30-day user window measured 59 ms and the 500-card browser aggregate
  1,914 ms.
- Canonical lowercase hex order equals big-endian 16-byte order, so `(review_time, log_id)`
  cursor ordering is unchanged. The migration tests a tied `review_time` in both directions.
- The schema is a public contract: an older app refuses a schema-44 library. Downgrade
  restores schema 43 with exact text ids.
- Historical migrations that aggregate review logs still read the old TEXT/DATE shape
  through the tolerant result processors; binding a log id by key against a pre-44 library
  is not supported because libraries are migrated before use.
- The remaining UUID columns (`user_id`, `card_id`, `preset_id`, and the wider key graph)
  stay text on SQLite.
