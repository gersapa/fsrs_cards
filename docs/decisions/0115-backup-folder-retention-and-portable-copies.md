---
title: "0115 — Backup folder, retention, and portable copies"
summary: "ADR 0024 delivered integrity-checked online snapshots beside the library and an in-app restore with rollback. The folder and the ten-daily retention were…"
status: "Accepted"
date: "2026-11-10"
---

# 0115 — Backup folder, retention, and portable copies

- **Status:** Accepted
- **Date:** 2026-11-10
- **Supersedes:** parts of ADR 0024 (fixed backups folder, fixed ten daily snapshots,
  restore only by file name inside that folder)

## Context

ADR 0024 delivered integrity-checked online snapshots beside the library and an in-app
restore with rollback. The folder and the ten-daily retention were fixed, and restore only
accepted a backup name from `<library_dir>/backups`. Users who keep the library on a small
system drive, or who want a copy on a USB drive or cloud-synced folder, had to move files by
hand and could not restore them from the app.

## Decision

### Per-profile settings

- Schema **38** adds `backup_settings` (`user_id` PK/FK, nullable `directory`, integer
  `daily_retention` default 10, `updated_at`). A missing row means the
  `<library_dir>/backups` folder and ten daily snapshots. Retention is 1–100 and applies
  only to `daily` snapshots; manual, pre-migration, and pre-restore snapshots are never
  pruned automatically.
- `GET /v1/maintenance/backups` returns the effective folder, the settings, and
  `directory_available`; `GET/PUT /v1/maintenance/backups/settings` reads and writes the
  preference. `PUT` requires `directory`, with `null` meaning the default, so an omitted
  field cannot silently reset a chosen folder. The API validates the folder is absolute,
  creatable, a directory, and writable.
- The preference is machine-local app state. It is not part of Library JSON export/import
  and does not travel with the library.
- Changing the folder affects future snapshots; existing files stay where they are.

### Startup safety

- The pre-migration snapshot is always written beside the library, so a disconnected custom
  drive cannot block or delay a schema upgrade. When a custom folder is configured and
  usable, a verified copy is written there best-effort.
- Daily and manual snapshots use the configured folder. A failed daily snapshot falls back
  to the library-adjacent folder and logs; manual failures surface an error.
- Startup reads the preference with a read-only SQLite connection and tolerates an older
  schema, malformed values, and non-absolute paths, falling back to defaults.

### Portable copies and restore

- `POST /v1/maintenance/backups/export` writes a fresh verified snapshot to an exact
  `.sqlite` path, pairs the media companion, refuses a silent overwrite, and keeps the
  previous pair recoverable until the new pair is published.
- `POST /v1/maintenance/backups/validate` checks a file before restore: read-only
  `PRAGMA integrity_check`, `library_meta.schema_version` and `library_id`, expected tables,
  and the media companion's schema and library identity. It refuses files from a newer app,
  another library, and the live library set (main, WAL, SHM, media, media WAL/SHM).
- Restore is desktop-only. Rust validates the absolute path, stages the selected pair
  before stopping the sidecar, replaces the library, and keeps the existing rollback and
  relaunch behavior. The UI validates through the API first and warns when a backup has no
  media companion.
- The desktop shell owns the folder/file pickers; the browser workbench shows the settings
  and snapshot list but not file operations. These routes are a local-desktop capability,
  not an authorization boundary for a hosted deployment.

### Shared folders

A custom folder can contain snapshots from another library. Listings and daily pruning
compare each file's `library_meta.library_id` with the open library, so retention never
deletes another collection's files and the UI never offers a foreign snapshot for restore.

## Consequences

- Backups remain unencrypted full-library files; users must protect whichever folder they
  choose.
- A folder on a slow network share can delay the launch-day snapshot. Migration safety does
  not depend on it because the pre-migration snapshot is local.
- Moving the library to another PC leaves the stored absolute folder unavailable; the
  Settings section reports it and offers **Use default folder**.
- Hosted PostgreSQL backups remain operator-run `pg_dump`/`pg_restore`. Encryption, offsite
  copies, scheduled snapshots while the app runs, and importing another library remain
  future work.
