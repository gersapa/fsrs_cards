---
title: "Review-log identifier BLOBs"
summary: "Store review-log identifiers as 16-byte SQLite BLOBs across the three connected tables, with exact migration, downgrade, and ordering checks."
status: "Delivered"
date: "2026-11-13"
adrs: "0144"
schema: "44"
---

# Review-log identifier BLOBs

## Outcome

Slice 24 adds the `UuidBlob` type and applies it to the three tables that carry a review-log
identifier:

- `review_logs.log_id`, `review_session_items.log_id`, and
  `card_presentations.review_log_id` are 16-byte `LargeBinary(16)` values on SQLite and
  native UUIDs on PostgreSQL.
- Migration `0046_review_log_id_blob` copy-swaps each SQLite table, audits that every
  stored id is canonical lowercase 32-character hex, converts text to BLOB, verifies every
  logical row, preserves NULL child ids, recreates every explicit index, and ends with an
  empty `PRAGMA foreign_key_check`.
- The downgrade converts BLOBs back to canonical hex text and restores schema 43.
- PostgreSQL only bumps the schema version; its UUID columns and indexes are unchanged.
- Canonical lowercase hex order equals big-endian BLOB order, so the `(review_time, log_id)`
  cursor order is unchanged. The migration test covers a tied `review_time` in both
  directions.

## Evidence

- The 146,000-row fixture measured **619.79 B/log = 90.49 MB/year** at 400 reviews/day
  (table 251.48 B, indexes 368.30 B), down from 676.06 B/log and 98.71 MB/year at schema 43
  and 848.12 B/log and 123.83 MB/year at schema 42: **26.9% below baseline** and **8.3%
  below Slice 1**.
- Candidate query p95: daily slot count 0.032 ms, retention grouping 0.032–0.037 ms,
  `list_for_card` 0.735 ms, 30-day `list_for_user` 59.413 ms, and the 500-card browser
  aggregate 1,914 ms. The mechanical comparison passes the ≤630 B/log and
  `1.2× baseline + 1 ms` gates.
- `tests/integration/test_migration_0046.py` passed, including BLOB conversion, tied-time
  ordering, child-table conversion, foreign keys, and exact downgrade. The full migration
  round-trip, store suite, sessions, planning, browser, statistics, transfer, maintenance,
  desktop, backup, and optimizer suites passed.
- Full backend gate `pnpm ci:backend` passed: **1003 passed, 7 skipped**.
  `pnpm ci:frontend` passed; the OpenAPI snapshot and generated client were unchanged;
  `pnpm docs:check` passed.
- Pre-migration drill on a copy of the live library: schema 42 → 44, 178/178 logs preserved,
  all three identifier columns became 16-byte BLOBs, the merged index remained, and the
  pre-migration snapshot stayed schema 42 with 178 logs.
- PostgreSQL suite not run because `TEST_POSTGRES_URL` is unset; the PostgreSQL branch only
  bumps the schema version.
