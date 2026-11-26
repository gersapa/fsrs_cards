---
title: "0210 — Statistics projection rule version and recompute"
summary: "Schema 60 records the rule version a user's statistics projection follows; stale versions read the exact raw log until scripts/recompute_statistics.py rebuilds them."
status: "Accepted"
date: "2026-11-26"
---

# 0210 — Statistics projection rule version and recompute

- **Status:** Accepted
- **Date:** 2026-11-26
- **Related:** ADR 0209 (statistics projections), the audit decision register D-37.

## Context

`statistics_review_buckets` stores `elapsed_bucket`, whose boundaries encode
`MATURE_THRESHOLD_DAYS`, and derives `local_hour` at write time. Changing either
rule would leave existing rows describing rules that no longer apply, with no
signal to the reader. The projections are derived data, so the fix is to detect
the mismatch and rebuild; the only question is where the marker lives.

## Decision

- **Schema 60 / migration `0062_statistics_rule_version`** adds
  `users.statistics_rule_version` (integer, not null, default 1) and bumps the
  library schema to 60. Existing libraries are marked version 1, the ruleset
  the projection shipped with. The downgrade drops the column and restores 59.
- **One code constant.** `STATISTICS_RULE_VERSION` in
  `infrastructure/statistics/projections.py` is the current ruleset. It is
  bumped whenever the elapsed boundaries, the local-hour derivation, or the
  stored dimensions change. Every projection rebuild — append-time maintenance
  is unaffected — stamps the user's row with the current value.
- **Stale reads are exact, not empty.** When a user's stored version differs,
  unscoped statistics read the active raw log (the same join used by the raw
  path) until the rebuild runs. The projection is not partially mixed into the
  result.
- **Recompute is an explicit operation.** `scripts/recompute_statistics.py`
  rebuilds one user (`--user`) or every user (`--all`) in bounded keyset
  batches and commits per user. A rule change ships as: bump
  `STATISTICS_RULE_VERSION`, ship a migration that updates the column default,
  then run the command for existing libraries. The command also repairs an
  imported library whose projection was built elsewhere.
- **Deleted history is subtracted at read time.** Unscoped reads take the
  projection and subtract the grouped buckets of logs whose card has no active
  definition/note pair, replacing the earlier full fallback while any content
  sat in the Recycle Bin. This keeps the output equal to the raw active-log
  path without making a large bin slow every statistics request.

## Consequences

- A stale projection costs the raw-log read only until the command runs; it
  never serves wrong numbers.
- New users get the current version from the column default. A future ruleset
  change must update that default in its migration, or new users would start
  stale.
- Import/restore and recycle-bin rebuilds stamp the current version, so a
  restored library is immediately eligible for projection reads.
- Tests cover the stale fallback, the rebuild stamp, the 0062 round-trip, and
  the existing projection-versus-raw equivalence cases.
