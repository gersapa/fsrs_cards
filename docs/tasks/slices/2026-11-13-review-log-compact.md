---
title: "Review-log compact storage"
summary: "Epoch-microsecond timestamps, integer study days and retention codes, and a merged daily-statistics index for review logs, with a lossless migration and downgrade."
status: "Delivered"
date: "2026-11-13"
adrs: "0142"
schema: "43"
---

# Review-log compact storage

## Outcome

Slice 23 moves `review_logs` to the schema-43 compact layout without changing any logical
value or external response:

- SQLite stores `review_time` and `created_at` as epoch microseconds, `study_day` as epoch
  days, and `retention_source` as a one-byte code. PostgreSQL keeps native timestamps,
  dates, and a `SMALLINT` retention code.
- `parameters_hash` stays text; stability/difficulty/desired-retention floats stay 64-bit;
  `created_at` stays independent and `scheduled_interval_days` stays stored.
- The two daily-statistics indexes are replaced by one
  `(user_id, preset_id, study_day, state_before, rating)` index; the history index remains.
- Migration `0045_review_log_compact` uses a SQLite copy-swap with exact logical-row
  equality checks and a `foreign_key_check` before publishing the new table. PostgreSQL
  changes the retention column type and indexes in place. The downgrade restores schema 42
  and the old index shape.
- Current readers tolerate legacy schema-42 TEXT/DATE/string storage through tolerant
  result processors and explicit aggregate types.

## Evidence

- The 146,000-row fixture measured **676.06 B/log = 98.71 MB/year** at 400 reviews/day,
  down from **848.12 B/log = 123.83 MB/year** on schema 42: a **20.3% reduction**. The table
  fell from 315.84 to 271.68 B/log and indexes from 532.28 to 404.38 B/log.
- Query p95 on the candidate: daily slot count 0.009 ms, retention grouping 0.009–0.010 ms,
  `list_for_card` 0.842 ms, 30-day `list_for_user` 118.206 ms, and the 500-card browser
  aggregate 1,917 ms. The mechanical `compare` passes the ≤679 B/log and
  `1.2× baseline + 1 ms` gates.
- `tests/integration/test_migration_0045.py`: 2 passed, including exact row-for-row
  conversion/downgrade and legacy-reader compatibility. The full migration round-trip and
  schema-version assertions pass.
- Full backend gate `pnpm ci:backend` passed: **1002 passed, 7 skipped**. Focused suites
  also passed: `fsrs_store` 17; sessions, planning, browser, and optimizer 138; transfer,
  maintenance, desktop, and backup. `pnpm ci:frontend` passed; the OpenAPI snapshot and
  generated client were unchanged; `pnpm docs:check` passed.
- Pre-migration drill on a copy of the live library: schema 42 → 43, 178/178 logs preserved,
  `review_time`/`study_day`/`retention_source`/`created_at` became
  BIGINT/INTEGER/SMALLINT/BIGINT, the old two indexes were replaced by the merged index,
  and the pre-migration snapshot remained schema 42 with 178 logs.
- PostgreSQL suite not run because `TEST_POSTGRES_URL` is unset; the migration has a
  separate PostgreSQL branch.

## Addendum (2026-11-22): PostgreSQL constraint drop

The separate PostgreSQL branch was never exercised. Its first CI run failed while upgrading
to schema 45: `_retention_check_name` returned the stored
`ck_review_logs_ck_review_logs_retention_source`, and `op.drop_constraint` applied the
`ck_%(table_name)s_%(constraint_name)s` convention again, targeting a triple-prefixed name
that does not exist.

Upgrade and downgrade now drop the constraint by the exact catalog name with raw SQL. The
resulting schema is unchanged. SQLite's upgrade → downgrade base → upgrade round-trip passes
locally; the PostgreSQL suite in CI is the gate for this fix.
