---
title: "0120 — Desktop startup ordering and the schema fast path"
summary: "The desktop window shows Starting your library… until the bundled sidecar announces ready. That announcement used to wait for work that does not need to finish…"
status: "Accepted"
date: "2026-11-11"
---

# 0120 — Desktop startup ordering and the schema fast path

- **Status:** Accepted
- **Date:** 2026-11-11

## Context

The desktop window shows **Starting your library…** until the bundled sidecar announces
`ready`. That announcement used to wait for work that does not need to finish before the
first request: an Alembic upgrade even when the library was already current, the automatic
backup snapshot, and a full media-folder sweep with an index rewrite. The fixed frozen
Python startup dominates the remaining time, but the avoidable work was measurable and
could grow without bound with library size, image count, or a slow backup folder.

Two facts constrain the fix. First, `ensure_automatic` creates a snapshot only when the
newest one is older than the interval (30 minutes by default), so most launches pay a
listing rather than a snapshot. Second, `library_meta.schema_version` is not a complete
migration marker: the data-only revisions `0031_quick_add_materialized_defaults` and
`0032_optional_basic_copy_back` deliberately do not change it.

## Decision

### Readiness boundary

The sidecar emits `ready` after the schema check, any required migration (with its
pre-migration snapshot), the media companion safety checks, context construction, and
uvicorn start. It emits `ready` **before** the automatic backup snapshot and before the
unreferenced-image sweep and `media-index.csv` rewrite.

One post-ready maintenance thread runs, in order: the deferred media sweep, then
`create_startup_backup` when the library already existed, then `ensure_automatic` every
60 seconds. The sweep and the backup share a thread so the blob lock and the backup lock are
never nested across threads. Shutdown sets the stop event first, joins for five seconds, and
skips disposing the context while the thread is still alive.

The safety checks stay synchronous: companion identity/version checks, the v1→v2 media
migration, `ensure_media_schema`, the missing/empty/mismatched-store refusals, the
pre-migration snapshot, and the newer-schema refusal. Only the sweep and the index rewrite
move. The deferred sweep holds the blob-store lock and reads media rows through a raw
read-only SQLite connection, so it does not take the application engine's
`BEGIN IMMEDIATE` write lock while requests are served.

### Schema fast path

`EXPECTED_ALEMBIC_REVISION` joins `EXPECTED_SCHEMA_VERSION` in
`infrastructure/database/schema.py` and must be bumped with **every** revision, including
data-only ones. Alembic is skipped only when both `library_meta.schema_version` and
`alembic_version.version_num` equal those constants. Any other state takes the previous
path unchanged: pre-migration snapshot, then Alembic to head. There is no stamping;
migration metadata is never rewritten to force the fast path. Alembic is imported inside
`migrate()`, so the common at-head launch never imports it.

### Supporting changes

- `FSRS_BOOT_TRACE=1` writes `boot_phase` JSON lines to standard error; standard output
  stays reserved for the ready/error protocol.
- The 60-second automatic-backup check filters snapshot filenames to the interval window
  before opening any database, while still checking `library_id` on in-window candidates so
  a shared backup folder cannot suppress another profile's backup. `disk_usage` reuses the
  listing already computed for the Backups panel.
- The workbench polls `backend_info` every 75 ms instead of 250 ms, starts the profile
  registry probe alongside the HTTP probes, and treats the identity registry sync as
  fire-and-forget. The lock screen still resolves before `/v1/auth/me`. The Rust shell
  writes `profiles.json` only when the name or password flag actually changed.

## Consequences

- Measured on a copy of a real profile with the frozen backend: the post-import phases show
  context/app/socket work finishing in about 22–42 ms, and the deferred sweep plus a due
  snapshot completing about 100 ms **after** `ready` (they used to run before it). The
  end-to-end launch-to-ready shift was 0.0–0.4 s across interleaved runs, inside this
  machine's ±1 s run-to-run spread. The reliably attributable saving is the startup
  maintenance work that is no longer on the ready path; it grows with image count, snapshot
  size, and backup-folder latency, and the remaining startup time is frozen-Python
  interpreter and import cost.
- A due snapshot now appears a fraction of a second after the workbench can make requests
  rather than blocking it. A crash during that first snapshot leaves only unparseable
  temporary files and atomic renames behind.
- The remaining startup time is frozen-Python imports and interpreter start, not app work;
  reducing it requires a build/import-level pass (recorded as future work).
- The public API, schema, backup format, and every scheduling path are unchanged.
- This record amends ADR 0022 (ready semantics), ADR 0115/0117 (when the startup automatic
  snapshot runs), ADR 0116 (when the startup sweep runs), and ADR 0118 (identity sync is
  best-effort).
