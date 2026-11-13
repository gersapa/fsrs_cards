---
title: "0003 — SQLite-first portable library"
summary: "The product needs a local-first, portable library that any application can read. A future webapp needs a server database. The fsrs-core persistence contract is…"
status: "Accepted"
date: "2026-10-31"
---

# 0003 — SQLite-first portable library

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

The product needs a local-first, portable library that any application can read. A future
webapp needs a server database. The fsrs-core persistence contract is behavior-based and
not tied to PostgreSQL.

## Decision

- One library is one `.sqlite` file.
- SQLAlchemy 2 Core and Alembic are used with portable constructs only: `Uuid`,
  `DateTime(timezone=True)`, `String`, `Text`, `Integer`, `Float`, `Boolean`, `JSON`.
  No `JSONB`, arrays, advisory locks, or PG-only SQL.
- Timestamps are normalized to UTC by `UtcDateTime`; SQLite stores canonical UTC and the
  adapter returns aware datetimes. Study days are stored separately.
- SQLite connections set `foreign_keys=ON`, WAL, and a busy timeout. Scheduling writes use
  `BEGIN IMMEDIATE` in the store slice.
- Alembic uses batch mode; migrations are reversible and round-trip tested.
- `library_meta` publishes the schema version. Table and column names are a public
  interoperability contract.

## Consequences

- The fsrs-core store contract must pass against SQLite before any card UI.
- PostgreSQL migration requires a URL change, migration translation, and concurrency
  adjustments for daily claims and cursors; domain code stays unchanged.
- Live libraries have WAL sidecars; backups must checkpoint or copy all three files.
- SQLite's `Uuid` storage is 32-character hex rather than hyphenated text; document this
  for external readers.
