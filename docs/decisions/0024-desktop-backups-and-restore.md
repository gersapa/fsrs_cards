---
title: "0024 — Desktop library backups and in-app restore"
summary: "The desktop library is a single SQLite file with WAL sidecars. The repository documented \"checkpoint or copy all three files\" but had no backup implementation,…"
status: "Accepted"
date: "2026-10-31"
---

# 0024 — Desktop library backups and in-app restore

- **Status:** Accepted
- **Date:** 2026-10-31

## Context

The desktop library is a single SQLite file with WAL sidecars. The repository documented
"checkpoint or copy all three files" but had no backup implementation, no restore path, and
no protection before schema migrations. A working local-first app needs both a proven
import-to-review loop and a safe way to snapshot and recover the library.

## Decision

- **Snapshots:** full SQLite database copies created online with
  `sqlite3.Connection.backup` (committed WAL content included) under
  `<library_dir>/backups/`, named `library-YYYYMMDD-HHMMSS-<reason>.sqlite`. Reasons are
  `daily`, `pre-migration`, `manual`, and `pre-restore`. Each backup runs
  `PRAGMA integrity_check` before it is published and records the source
  `library_meta.schema_version`.
- **Automatic triggers:** the desktop sidecar creates a `pre-migration` snapshot before
  upgrading an existing older library (failure aborts startup rather than migrating
  unprotected), and a `daily` snapshot after migration when the newest daily is older than
  24 hours (best effort; failures are logged). A fresh install creates no snapshot until the
  next launch or a manual backup. The newest 10 daily snapshots are retained; manual,
  pre-migration, and pre-restore snapshots are never pruned automatically.
- **Manual backups and restore UI:** `GET/POST /v1/maintenance/backups` list and create
  manual or pre-restore snapshots. The Settings panel's "Data & backups" section lists
  snapshots, creates one, reveals the folder, and performs a two-step restore. Before a
  restore the UI creates a durable `pre-restore` snapshot through the API.
- **Restore lifecycle:** restoring is desktop-only. Rust validates that the selected name is
  a plain `library-*.sqlite` file inside the backups directory, stops the sidecar, copies the
  current library plus `-wal`/`-shm` to a transient rollback directory, replaces the library,
  and relaunches synchronously. If startup fails, it restores the rollback set and relaunches;
  the UI reloads because the sidecar's port and launch token change. A failed rollback leaves
  the rollback directory and reports its path.
- **Hosted mode:** backups remain an operator responsibility using `pg_dump`/`pg_restore`.
  `GET /v1/maintenance/backups` returns `supported: false`; `POST` returns 409
  `backup_unsupported`.
- **No schema change:** this slice does not change `library_meta.schema_version` (8) and adds
  no tables.

## Consequences

- Backups contain the entire local library, including identity rows; they are unencrypted and
  inherit the user profile's filesystem permissions. Users must protect the backups folder.
- Manual, pre-migration, and pre-restore snapshots are unbounded; daily snapshots are capped
  at ten. Disk usage should be monitored.
- Daily snapshots are launch-scoped: a long-running app does not create another daily until
  it restarts.
- Restore is destructive and requires a UI reload after any attempt that stopped the sidecar.
  Restoring an older-schema backup causes that library to be backed up again and migrated on
  relaunch.
- Browser/hosted clients cannot restore local files; hosted PostgreSQL backup automation,
  encryption, offsite copies, and scheduled in-app backups remain future work.
