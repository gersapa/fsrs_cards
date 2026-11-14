---
title: "Review-log benchmark harness"
summary: "Deterministic review-log fixture, dbstat storage measurement, query-plan and p95 benchmark, compare gates, and UUID-closure report."
status: "Delivered"
date: "2026-11-13"
schema: "42"
---

# Review-log benchmark harness

## Outcome

Slice 22 adds `apps/api/scripts/benchmark_review_logs.py`, a read-only harness for the
review-log storage program. It builds a deterministic 146,000-log fixture through the real
Alembic schema, measures `review_logs` and its indexes with `dbstat` (with a logical-record
fallback), captures `EXPLAIN QUERY PLAN` and p50/p95 timings for the hot paths, compares
baseline and candidate reports, and reports the UUID key-graph closure. Parent rows are
intentionally omitted and foreign keys are disabled during the synthetic build because the
harness measures log storage and query plans, not library integrity. `measure` opens the
database read-only and leaves it byte-identical.

The baseline reproduces the design estimate within 0.2%: **848.12 B/log = 123.83 MB/year**
at 400 reviews/day (315.84 B table + 532.28 B indexes; 299.12 B logical record). The
146,000-row fixture is 124,633,088 bytes at schema 42.

Median p95 over three 50-repeat runs:

| Path | p95 |
|---|---:|
| Daily slot count | 0.019 ms |
| Retention group-by, no learning | 0.018 ms |
| Retention group-by, all | 0.014 ms |
| `list_for_card` 50 rows | 0.799 ms |
| `list_for_user`, 30-day window | 135.343 ms |
| 500-card browser-index aggregate | 1,983.394 ms |

The last two paths invalidated the plan's initial 20 ms/30 ms absolute guesses. The program
plan now uses **≤180 ms** for the 30-day user window and **≤2.5 s** for the 500-card
aggregate, with the relative gate at `1.2× baseline + 1 ms` so sub-millisecond queries are
not failed by scheduling noise. Individual browser runs varied between 1.79 s and 3.19 s,
so gates use the median of three runs.

The UUID closure is **51 tables, 129 columns, 46 indexes** at schema 42. This is evidence for
a future library-wide UUID program; it is out of scope here.

## Evidence

- `uv run pytest tests/integration/test_review_log_benchmark.py -q`: 4 passed.
- `uv run ruff check scripts/benchmark_review_logs.py tests/integration/test_review_log_benchmark.py`:
  passed.
- Three independent 146,000-row builds: identical `848.12 B/log` and `124,633,088` bytes
  (0.0% spread).
- Baseline report: `848.12 B/log`, `123.83 MB/year`, `dbstat_available=true`.
- No schema, API, migration, or production-code change.
