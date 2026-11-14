---
title: "0005 — fsrs-core boundary"
summary: "fsrs-core is the authoritative FSRS-6 implementation for the Kuremo workspace. It exposes persistence ports rather than a database, and its contract must be…"
status: "Accepted"
date: "2026-10-31"
---

# 0005 — fsrs-core boundary

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

`fsrs-core` is the authoritative FSRS-6 implementation for the Kuremo workspace. It
exposes persistence ports rather than a database, and its contract must be satisfied by
this application.

## Decision

- `fsrs-core` is an editable path dependency and is never modified from this repository.
- The SQLite adapter lives under
  `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/` and implements
  `CardRepository`, `ReviewLogRepository`, `PresetRepository`, `UserSettingsRepository`,
  `UnitOfWork`, and `UnitOfWorkFactory`.
- The adapter must pass `fsrs_core.testing.contracts.run_store_contract()` plus
  SQLite-specific concurrency, pagination, and round-trip tests.
- Application code calls `ReviewService`, `QueueService`, and `StatsService`; it never
  calls py-fsrs and never reimplements scheduling math.
- py-fsrs imports are confined to the adapter; an AST test enforces this.
- Review logs are append-only. Versions are compare-and-set locks. One UnitOfWork per
  review submission.

## Consequences

- The store slice is the first feature slice and blocks card features.
- Any behavior change in `fsrs-core` can affect this app without a lockfile change
  because the dependency is editable; rerun integration tests after updating a sibling.
- The app must store UTC plus the computed study day and must not re-derive timezone
  rules.
