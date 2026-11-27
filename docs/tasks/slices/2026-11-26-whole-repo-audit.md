---
title: "Whole-repository audit follow-up"
summary: "Documentation truth, confirmed correctness/security fixes, scale and performance work, statistics projections and rule version, collision-proof dev tooling, and the hosted two-account review."
status: "Delivered"
date: "2026-11-26"
adrs: "0209, 0210"
schema: "60"
---

# Whole-repository audit follow-up

## Objective

Audit the whole repository for documentation drift, correctness and security
defects, and measured performance bottlenecks; fix what the user decided; record
every remaining item as Done, Pending, or Needs future attention.

## Changes

- Documentation drift corrected; ADR 0204 renumbered.
- Confirmed P1/P2 findings fixed: hosted account scoping and bundle-token
  exposure, local-mode guard, split-set path escape, `.fsz` restore ownership,
  backup identity, review idempotency and session membership, cache generation,
  browser projection drift, scale limits, and more — see the
  [audit ledger](../2026-11-26-whole-repo-audit-ledger.md).
- Performance: review transition no longer repaints the old question without its
  answer; next-card delta patches the queue; desktop export streams in 6 MiB
  chunks; Overview defaults to 12 months; statistics read exact precomputed
  projections (schema 59, ADR 0209); a rule version and recompute command keep
  the projection truthful (schema 60, ADR 0210).
- Dev tooling: every loopback port is allocated by binding to 0; Cargo targets
  are per worktree; Playwright ports are dynamic; a two-stack smoke test proves
  concurrent launches.
- Hosted review: two-account isolation, token revocation, backup unavailability,
  and scoped provider keys passed. Hosted sign-out seals account-scoped browser data
  with a server-derived key and restores it on the next login (ADR 0211).

## Verification

`pnpm ci:backend`, `pnpm ci:frontend`, docs generate/check, documentation and
help tests, review and Overview E2E, both hosted auth specs, Alembic round-trip
to `0062_statistics_rule_version`, Tauri `cargo check`, and a real `pnpm desktop:dev`
launch that opened the app window and reached the API. D-22 (PostgreSQL) remains
deferred.

## Decisions

The [decision register](../2026-11-26-audit-decision-register.md) records D-01
through D-39; all are delivered or closed except D-22. Plans:
[decided work](../2026-11-26-audit-decided-work-plan.md),
[performance](../2026-11-26-post-audit-performance-plan.md), and
[follow-up](../2026-11-26-post-audit-followup-plan.md).
