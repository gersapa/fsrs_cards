---
title: "0116 — Content-addressed media and incremental media backups"
summary: "ADR 0105 stored every image in library.media.sqlite as a content BLOB and paired the whole file with every backup. That is simple for a small image library,…"
status: "Accepted"
date: "2026-11-11"
---

# 0116 — Content-addressed media and incremental media backups

- **Status:** Accepted
- **Date:** 2026-11-11
- **Amends:** ADR 0105 (media bytes move out of the companion BLOB)

## Context

ADR 0105 stored every image in `library.media.sqlite` as a `content` BLOB and paired the
whole file with every backup. That is simple for a small image library, but the owner's
library is expected to reach roughly 10 GB and change often. Copying 10 GB for every
30-minute snapshot — even when images did not change — is not viable, and hardlinks only
help while the media database is completely unchanged.

## Decision

### Blob files

- Desktop images live under `<library stem>.media/` (for `library.sqlite`,
  `library.media/`) as individual files named
  `YYYY/MM/YYYYMMDD-<sanitized-original-name>[-N].<ext>`. The original name is sanitized for
  Windows-reserved/path characters, the extension comes from the detected MIME type, and a
  numeric suffix resolves a same-date/name collision. `media-index.csv` in the blob root
  lists date, original name, storage name, SHA-256, size, dimensions, and media id.
- The companion is schema **2**. `media_files.storage_name` is the authoritative path;
  `content` becomes nullable and is NULL for desktop rows. The SHA-256 remains the dedupe
  and integrity key. Hosted PostgreSQL keeps the BLOB content and no storage name; the
  repository branches on whether the store has a blob root.
- Desktop uploads write a temp file, fsync, and atomically replace; identical bytes reuse the
  existing file and storage name. Reads load the file; a missing file raises a clear media
  error and a re-upload of the same bytes repairs it. Uploads, deletes, and blob cleanup
  share one process lock.
- Deletion is reference-counted across users; a file is removed only when no row for any
  user references its hash. The startup sweep removes unreferenced files only after a
  grace period and ignores the index/temp files. It never runs when the companion is newly
  created or identity-less while the blob root is non-empty, because that state would
  otherwise delete an intact image library.

### One-time migration

- A schema-1 companion is migrated before the media engine opens: checkpoint and close the
  old database, stream its rows into a new `library.media.v2.sqlite`, write and verify every
  blob file, rebuild the index, then swap. The old database and its sidecars are kept as
  `*.pre-v2*`; a marker and a preflight free-space check make a crash between renames
  recoverable. `.pre-v2` files are never listed or swept as backups.
- The desktop ready timeout is raised for this one-time migration, and desktop startup moves
  the migration before the startup automatic backup so the 10 GB v1 companion is not copied
  twice.
- Hosted stores keep BLOB content and need no file migration.

### Backups and restore

- A managed snapshot is the main database, a small media metadata database, and a JSON
  manifest of `{sha256, storage_name, size}` entries. Images live in a per-library,
  hash-named store under `<backup_dir>/media-blobs/<library_id>/`.
- Snapshot creation takes a media metadata snapshot before and after the main snapshot,
  ensures both sets of blobs in the backup store (hardlink or verified copy), merges the two
  metadata sets, writes the manifest, publishes media metadata and manifest, then publishes
  the main database last. This closes the upload/delete race between the two databases.
- Format is decided by the media companion schema, not by manifest presence: schema 1 is
  legacy BLOB media and is restored then migrated; schema 2 requires a complete manifest and
  its blobs. Validation checks hashes, friendly storage names, paths inside the backup
  folder, and file sizes.
- Restore stages the database pair and manifest, validates blobs, stops the sidecar, moves
  the live blob root aside, materializes the restored blobs under their friendly names,
  replaces the databases, and relaunches. A failed launch removes the new blob root and
  restores the previous one, so a rollback also rolls back the images.
- Retention removes media metadata and manifests with their snapshot; a mark-and-sweep over
  retained manifests removes backup blobs no longer referenced.
- "Save a copy" writes a self-contained folder (`library.sqlite`, `library.media.sqlite`,
  `media-manifest.json`, `media-index.csv`, and `media/<friendly-name>`). Restore from a
  folder validates it first; legacy single-file backups still restore and migrate.

## Consequences

- Backups copy only new images; a 10 GB library with a few new images per interval copies a
  few new files, not 10 GB.
- The media database becomes small (metadata only), so it can be snapshotted every 30
  minutes cheaply.
- The one-time migration needs temporary disk space and a longer first start; the old media
  database is retained until the user deletes `*.pre-v2`.
- Hosted PostgreSQL remains BLOB-backed; content-addressed media is desktop-only.
- Hardlinked blobs share data with the live media folder; deleting a live file does not free
  data still linked from a backup. Users should not edit files inside the media folder.
- Encryption, offsite copies, and a content-addressed store for hosted deployments remain
  future work.
