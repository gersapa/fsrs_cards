---
title: "0117 — Tiered automatic backups"
summary: "The first backup refinement kept a fixed number of daily snapshots and relied on the launch to create them. A long session could lose hours of work, and a flat…"
status: "Accepted"
date: "2026-11-11"
---

# 0117 — Tiered automatic backups

- **Status:** Accepted
- **Date:** 2026-11-11
- **Amends:** ADR 0115 (retention becomes a GFS policy)

## Context

The first backup refinement kept a fixed number of daily snapshots and relied on the launch
to create them. A long session could lose hours of work, and a flat list did not show which
snapshots were the meaningful daily/weekly/monthly recovery points. ADR 0116 made media
incremental, so frequent snapshots are now affordable.

## Decision

- New automatic snapshots use reason `auto` and are named
  `library-YYYYMMDD-HHMMSS-auto.sqlite`. Legacy `daily` files remain readable and count as
  automatic for retention. Manual, pre-migration, and pre-restore snapshots are never pruned.
- Settings gain `auto_interval_minutes` (default 30, range 5–240), `recent_count` 10 (1–100),
  `daily_count` 7 (0–365), `weekly_count` 4 (0–104), and `monthly_count` 6 (0–120).
  `0` disables a tier. Migration `0041_backup_retention_tiers` (schema **39**) adds the
  columns, backfills `recent_count` from the old `daily_retention`, and drops the old column
  with a reversible downgrade.
- The desktop sidecar checks about once a minute whether the interval elapsed and creates one
  automatic snapshot. Startup also creates one when due. The check uses the shared backup
  service lock, so automatic and manual snapshots cannot interleave; a future-dated snapshot
  is treated as due rather than stopping the schedule.
- Retention keeps the union of: the newest `recent_count` automatic snapshots; the newest
  snapshot of each of the newest `daily_count` distinct UTC dates; each of the newest
  `weekly_count` distinct ISO `(year, week)` keys; and each of the newest
  `monthly_count` distinct UTC `(year, month)` keys. A file can serve several tiers.
  Everything else automatic is deleted with its media metadata/manifest and pruned blobs.
- Pruning runs only after a snapshot is actually created or settings change, not on every
  idle check. It is skipped if the live library identity cannot be read.
- The list response returns the tier labels computed by the same selection used for pruning,
  so the UI cannot disagree with retention. It also reports total disk usage. The Settings
  section edits the interval and four counts and shows the effective recovery window:
  30-minute snapshots cover the recent window (about 5 hours by default), then one per day
  for 7 days, one per week for 4 weeks, and one per month for 6 months.
- Automatic snapshots stop when the app is closed; manual backups are kept until deleted.
  No snapshot is taken on exit because the sidecar stop deadline is shorter than a large
  snapshot.

## Consequences

- The 30-minute guarantee applies to the recent tier. Older recovery points are coarser by
  design; users who need a longer sub-day window raise `recent_count`.
- A snapshot that takes longer than the interval simply delays the next one; the lock keeps
  the operation safe.
- Manual and pre-restore snapshots still grow until the user deletes them.
- Separate tier folders, duplicate named archives, encryption, offsite copies, hosted
  automation, and hardlink deduplication remain out of scope.
