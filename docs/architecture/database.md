---
title: "Database and Persistence"
summary: "A library is a main .sqlite file plus, once media is used, a companion library.media.sqlite metadata database and a library.media/ media folder in the same…"
status: "Active"
date: "2026-11-18"
---

# Database and Persistence

- **Status:** Architecture of record for the library file, schema, migrations, backups,
  import/export storage, and PostgreSQL portability. Current slice and refinement state
  lives in `docs/tasks/slice-roadmap.md`.
- **Date:** 2026-11-18

## Library files

A library is a main `.sqlite` file plus, once media is used, a companion
`library.media.sqlite` metadata database and a `library.media/` media folder in the same
directory. The main file holds content, scheduling, presentation, planning, and identity
rows. Users can copy all three between PCs and open the main file with any SQLite client;
copying only the main file keeps notes and scheduling but every media reference renders its
alt-text fallback.

The default development paths are `apps/api/data/library.sqlite`,
`apps/api/data/library.media.sqlite`, and the `apps/api/data/library.media/` media folder
(`LIBRARY_PATH` overrides the main path; `MEDIA_DATABASE_URL` overrides the companion
entirely).

The packaged desktop app stores each **profile's** set under
`%LOCALAPPDATA%\app.fsrscards.workbench\profiles\<profile-id>\library.sqlite`,
`library.media.sqlite`, and `library.media\` on Windows. An app-level `profiles.json`
beside the `profiles\` folder lists profile UUIDs, names, lock hints, and the active
profile; it holds no card content. The sidecar checks the schema before serving: a library
already at both `EXPECTED_SCHEMA_VERSION` and `EXPECTED_ALEMBIC_REVISION` skips Alembic
entirely (a data-only revision still forces the upgrade path); anything else takes a
pre-migration snapshot and runs Alembic to head, so installing a newer app migrates an
existing library on the next launch. It refuses to open a main library whose
`library_meta.schema_version` is newer than the app supports and never deletes data
on failure (ADR 0120). Its log is written to
`%LOCALAPPDATA%\app.fsrscards.workbench\logs\api.log`.

SQLite runs in WAL mode. A live library may have `library.sqlite-wal` and
`library.sqlite-shm` sidecars; the companion has its own `-wal`/`-shm`. The desktop app
creates consistent snapshots with SQLite's online backup API rather than copying a live
file; the sidecar also checkpoints WAL on clean shutdown. Manual copies of a live library
are safe only when all files are copied together after a checkpoint.

## Desktop profiles

A desktop profile is a complete library set, not a row in a shared library: its own main
database, media metadata, media folder, assistant index, `backups/` folder, settings, and
optional password hash. Nothing is shared between profiles at the data level.

- **Registry:** `profiles.json` (version 1) beside `profiles\`. Profile UUIDs derive the
  folder path; no user-editable path is stored. Writes are atomic with a `profiles.json.bak`
  copy. A corrupt registry is quarantined and rebuilt from `profiles\<uuid>` folders; a
  newer registry version is refused, never overwritten. JSON is retained because the
  registry is a tiny single-writer index read before the backend starts; SQLite is
  reconsidered only for concurrent writers or substantially richer shell state (ADR 0150).
- **One active profile:** the Tauri shell stops the sidecar, updates the registry, and
  launches the sidecar with that profile's `LIBRARY_PATH`. The backend process serves one
  profile at a time.
- **Window state:** `window-state.json` (version 1) beside `profiles.json` maps profile
  UUIDs to device-local main-window bounds and a maximized flag. A profile with no entry
  opens maximized; a resize or move is saved for the active profile on close and profile
  switch, and restored on launch or switch after fitting to a connected monitor's work
  area. Deleting a profile removes its entry. The file is not part of a portable profile
  backup.
- **Migration:** on the first launch after ADR 0118, the old `library\` folder is renamed
  into `profiles\<id>\` (same volume, atomic), the embedding model moves to the shared
  `models\` folder, a `pre-migration` snapshot is written first, and the registry is
  written last. A marker and orphan-folder scan recover an interrupted move. The move is
  one-way.
- **Backups:** each profile has its own backup settings (stored in its library) and default
  `backups\` folder. A shared folder remains safe because listings/pruning filter by
  `library_meta.library_id`.
- **Final archives:** deleting a profile writes a self-contained portable folder under
  `profile-archives\<...>` outside the profile, then removes the profile folder. Erase
  (forgotten password) and forget (missing folder) share the removal transition. Removing
  the last profile creates a new empty `Default` with a new UUID and library identity, so
  the registry is never empty; the old final archive is retained but is a foreign library
  and is refused by the restore guard (ADR 0150).
- **Restore safety:** restore targets the active profile. A backup from another profile is
  refused by `library_meta.library_id`, and a backup whose library identity cannot be
  proven is not accepted. Copying a profile folder duplicates its library identity and is
  unsupported.
- **Schema:** profiles add no tables and no migration; the main schema is **73** and the
  media companion schema is **7**.

## Companion media store

`library.media.sqlite` is owned by the media module and has its own versioned schema
(`media_meta.schema_version = 7`), created idempotently at startup. Desktop media bytes live
in a content-addressed blob root, `<library stem>.media/`, not in the database:

| Table / area | Contract notes |
|---|---|
| `media_meta` | One row: `schema_version`, the owning main `library_id`, `created_at`. A newer schema or a companion from another library is refused. |
| `media_files` | `media_id` (UUID PK), `user_id` (no cross-database FK), `sha256`, `mime_type` (the eleven canonical types: `image/png`, `image/jpeg`, `image/webp`, `image/svg+xml`, `video/mp4`, `audio/mpeg`, `audio/wav`, `audio/mp4`, `audio/aac`, `audio/ogg`, `audio/flac`), `original_name`, `description` (nullable free text), `byte_size`, nullable `width`/`height` (both set for images and video, both NULL for audio), nullable `duration_ms`, nullable `content` BLOB, nullable `storage_name`, `created_at`, nullable `deleted_at`. Dimension and duration checks reject partial/zero values. Unique `(user_id, sha256)` deduplicates identical bytes per user, including a row in the Recycle Bin. Desktop rows have a storage name and NULL content; hosted rows have content and no storage name. `original_name` is a display label; `storage_name` is the immutable blob path. `(user_id, deleted_at)` is indexed. |
| `media_tags` | `user_id`, `media_id`, canonical `tag` (`String(64)`), `created_at`; primary key `(user_id, media_id, tag)` plus `(user_id, tag)` and `media_id` indexes. No cross-database FK; purging media removes its rows explicitly. Tags are NFC, whitespace-collapsed, casefolded, and capped at 32 per media. Tags on a recycled row are frozen until restore. |
| Blob root | Desktop files are `YYYY/MM/YYYYMMDD-<sanitized-name>[-N].<ext>` under the blob root, with `.png`/`.jpg`/`.webp`/`.svg`/`.mp4`/`.mp3`/`.wav`/`.m4a`/`.aac`/`.ogg`/`.flac` chosen from the canonical MIME type. The storage name is authoritative; the SHA-256 is the integrity/dedupe key. `media-index.csv` lists date, original name, storage name, hash, size, dimensions (empty for audio), media id, and deleted state. |

A schema-1 companion is migrated before the media engine opens: its BLOBs are written to
the blob root, the metadata is copied into a current-schema database, and the old file is
kept as `*.pre-v2*`. Versions 2–6 are rebuilt in place at startup because SQLite cannot
relax `NOT NULL` or replace a CHECK constraint: the table is renamed, recreated with
nullable dimensions, `duration_ms`, `description`, and the eleven-type MIME check, its rows are copied in one
transaction, and the indexes and unique key are recreated (ADR 0129). Hosted PostgreSQL
drops NOT NULL, adds `duration_ms`, and replaces the checks instead. Uploads are atomic;
purging a row removes a file only when no user still references its hash. Startup validates
the store synchronously and refuses to open when a newly created or identity-less companion
meets a non-empty blob root; the unreferenced-file sweep and `media-index.csv` rewrite then
run in the post-ready maintenance thread (ADR 0120).

The content endpoint reads the blob file (or the hosted BLOB) and serves its canonical
content type with an ETag, `private` caching, and `nosniff`; an `image/svg+xml` response
also carries a restrictive `Content-Security-Policy` (`script-src 'none'`, no external
loads) so a direct navigation or downloaded copy cannot execute markup. SVG is
rendered only through `<img>` in the workbench, never inlined into a field (ADR 0240);
metadata queries select only
metadata columns. It deliberately serves recycled rows until they are purged so the
Recycle Bin can render them. `Range`/`206` is not implemented: the workbench plays the whole
blob from a local object URL. The main DB schema is unchanged by media (currently 48) and
has no media table. On PostgreSQL the same metadata table lives in the main database (or
`MEDIA_DATABASE_URL`) with BLOB content; `pg_dump` covers it. Desktop backup/restore media
placement assumes the default companion layout beside the library; `MEDIA_DATABASE_URL` is
a development override.

The Media Library API derives a media `kind` (`image` / `audio` / `video` / `other`) from
the MIME prefix; there is no `kind` column. `GET /v1/media` filters, sorts, and pages in the
service after reading companion metadata and the content usage map; `GET /v1/media/{id}`
returns the first 100 note references through the content module; bulk and delete-unused
requests soft-delete only active, unused rows. `deleted=true` lists the Recycle Bin, and
restore/purge/empty operate on recycled rows (ADR 0124). `GET /v1/media/{id}/tag-suggestions`
ranks the existing tag vocabulary from image/note context and an optional semantic lookup
over the derived note index; suggestions are computed at request time and are not stored
(ADR 0130). Thumbnails are generated in the browser, not stored: images are decoded and
downscaled, video rows draw a first frame, and audio rows use the kind icon.

## Backups and restore

The desktop backup service writes main snapshots named
`library-YYYYMMDD-HHMMSS-<reason>.sqlite`, with reasons `auto`, legacy `daily`,
`pre-migration`, `manual`, and `pre-restore`. Each snapshot is written through a unique
temporary file, checked with `PRAGMA integrity_check` in read-only mode, and tagged with the
source `library_meta.schema_version`. Automatic snapshots are attempted every 30 minutes
while the sidecar runs (settings `auto_interval_minutes`); startup also creates one when
due, in the post-ready maintenance thread rather than before the backend reports ready
(ADR 0120). The 60-second due check filters snapshot filenames to the interval window and
opens only in-window candidates to apply the library identity filter.

For a current media store, the same snapshot writes a small
`library-YYYYMMDD-HHMMSS-<reason>.media.sqlite` metadata database, a
`*.media.manifest.json` listing `{sha256, storage_name, size}`, and shares a per-library
hash-named image store under `<backup_dir>/media-blobs/<library_id>/`. The service takes a
media metadata snapshot before and after the main snapshot, ensures both sets of blobs
(hardlink or verified copy), merges the metadata, and publishes the main database last.
This closes the upload/delete race between the two databases and copies only new images.
The merge keeps rows that exist only in the earlier snapshot (so the main snapshot cannot
point at a missing row) but lets the later snapshot win for `original_name`/`storage_name`
and for that media id's tags, preserving a rename or tag edit made during backup. Tags are
copied as part of the companion database and are not added to the manifest. Legacy
schema-1 companions (BLOB media) are snapshotted as a pair and migrate on restore.

`backup_settings` (migrations `0040_backup_settings`, `0041_backup_retention_tiers`,
then `0042_external_backup_reminders`, schema **40**) stores one row per user: nullable
`directory` (NULL means `<library_dir>/backups`), `auto_interval_minutes` (30, 5–240), and
`recent_count` 10, `daily_count` 7, `weekly_count` 4, `monthly_count` 6. The tier counts
form a GFS union: the newest recent snapshots plus the newest snapshot per selected UTC
day, ISO year-week, and month. A file can serve several tiers. The preference is
machine-local and is not part of Library JSON. The list also returns
`directory_available`, tier labels, and total disk usage.

The same row carries the external backup reminder: `external_reminder_enabled` (default
true), `external_reminder_amount` 1, `external_reminder_unit` `weeks` (stored as
`days`, `weeks`, or `months`), nullable `external_default_directory`,
`external_reminder_started_at` (non-null tracking anchor), nullable
`external_last_export_at`, and nullable `external_snoozed_until`. The interval is amount +
unit (days 1–30, weeks 1–4, months 1–12); the due time is the last successful external
export plus one interval, with calendar months clamped at month end. If no export exists,
the tracking anchor supplies the start. Snooze is
`min(30, max(1, round_half_up(0.2 × interval days)))` from the click and is persisted; the
next due time is the later of the normal due time and the snooze. Any successful
`POST /v1/maintenance/backups/export` records the export and clears the snooze; internal
snapshots, restores, automatic snapshots, and the profile-deletion archive do not. The
reminder is checked while the app runs; hosted PostgreSQL reports it unsupported. This
state is machine-local and is not part of Library JSON.

- Backup settings and default folders are **per profile** because each profile is its own
  library. A shared folder is safe: listings and pruning compare `library_meta.library_id`,
  so another profile's snapshots are neither listed nor deleted.
- Deleting a profile first writes a self-contained portable archive under
  `profile-archives\` outside the profile. The archive is an archival recovery artifact,
  not a new snapshot in the maintenance listing; profile-local backups inside the deleted
  folder are removed with it.
- A `pre-migration` snapshot is always created beside the library before upgrading an older
  main library; if it fails the sidecar refuses to migrate. When a custom folder is
  configured, a verified copy is also written there best-effort, so a disconnected drive
  cannot block or delay the upgrade.
- `auto` snapshots are created after the configured interval; pruning runs only after a
  successful create or settings change and never deletes manual/pre-migration/pre-restore
  snapshots. If the configured folder is unusable, automatic snapshots fall back to the
  library-adjacent folder.
- Manual and pre-restore snapshots come from `/v1/maintenance/backups`; they are never
  auto-pruned. `POST /v1/maintenance/backups/export` writes a self-contained portable folder
  (`library.sqlite`, `library.media.sqlite`, manifest, index, and friendly-named images)
  after confirming overwrite. With `mode: dated`, the destination is a parent folder and the
  copy is written into a fresh `library-YYYYMMDD-HHMMSS-manual` child folder, so repeated
  reminder backups never replace an earlier copy.
- Listings and pruning only consider snapshots whose `library_meta.library_id` matches the
  open library, so a shared folder cannot leak another collection's backups or lose them to
  this library's retention.
- `POST /v1/maintenance/backups/validate` checks a file or folder read-only: integrity,
  schema version, expected tables, library identity, the media metadata format, manifest
  hashes/names/paths, and media presence/size. It refuses the live library set and backups
  from another library.
- Restore is desktop-only. Rust validates the absolute path or portable folder, the manifest
  and every image before stopping the sidecar, stages the database pair and manifest, keeps a
  transient rollback copy of both file sets (DB + WAL + SHM), moves the live media folder
  aside, materializes the restored friendly-named media, replaces the pair, and relaunches.
  A failed launch removes the new media folder and restores the previous one. The UI reloads
  because the port and launch token change.
- Snapshots contain the entire library pair (including identity rows) and are unencrypted;
  they inherit the user profile's file permissions. Backup manifests and media files are
  content-addressed and must not be edited. Hosted PostgreSQL backups remain
  `pg_dump`/`pg_restore` operations.

### One-off data repairs

Libraries written before ADR 0218 can be repaired with
`apps/api/scripts/restore_reviewed_bindings.py`. It finds reviewed bindings that the old
note-type conversion soft-deleted, parks the fresh binding holding the same note, template
name, and ordinal, and reactivates the reviewed one in place. Card rows and review logs are
never written, so due dates, FSRS state, and history return unchanged. The script reports
by default; `--apply` takes a `pre-restore` snapshot, checks integrity, revalidates each
pair, and writes both phases in one transaction. A fresh binding that gained reviews or
side rows after the conversion is skipped, and unreviewed bindings are ignored. The
statistics projection needs no rebuild because it is derived per review log (ADR 0219).

## Connection settings

Every application connection sets:

- `PRAGMA foreign_keys=ON`
- `PRAGMA journal_mode=WAL`
- `PRAGMA busy_timeout=5000`
- `PRAGMA case_sensitive_like=ON` (search matches folded text, or raw text when
  Match case is on; SQLite's default ASCII-insensitive `LIKE` would break the latter)

Every SQLite transaction starts with `BEGIN IMMEDIATE`. The adapter reads then writes
inside one transaction (daily-slot claims, compare-and-set updates), so taking the write
lock up front is what serializes competing writers. The engine opens connections with
`isolation_level=None` and issues `BEGIN IMMEDIATE` from SQLAlchemy's `begin` event; the
behavior is covered by the store tests.

## Slice 1 tables

Migration `0002_fsrs_store` adds the fsrs-full persistence contract
(`fsrs-full/docs/db-contract.md`). Emitted by `infrastructure/fsrs_adapter/models.py`.

| Table | Contract notes |
|---|---|
| `presets` | FSRS parameters as a 21-element JSON array, retention, step lists as JSON arrays of whole seconds, max interval, fuzzing, daily limits, `version`. Unique `(user_id, preset_id)` supports the composite card FK. |
| `cards` | One row per scheduling unit: state/step/memory values, `due`, `last_review`, `reps`, `lapses`, optional `retention_override`, `version`. Composite FK `(user_id, preset_id)` prevents cross-user preset references. |
| `review_logs` | Append-only; every `fsrs_core.domain.ReviewLog` field. Stored `study_day` is a plain date, never recomputed in SQL. Schema 43 stores `review_time`/`created_at` as SQLite epoch microseconds, `study_day` as epoch days, and `retention_source` as a one-byte code; `parameters_hash` stays text and floats stay 64-bit. Unique `log_id` and `(user_id, card_id, sequence)`; `sequence` is the app-allocated per-card append order and stays unique across a reset (ADR 0180). Indexes: history `(user_id, card_id, review_time)`, the merged daily-statistics `(user_id, preset_id, study_day, state_before, rating)`, and `(user_id, study_day, state_before)` for per-deck daily-limit counts. `preset_id` is indexed but not a foreign key so history survives preset deletion; the composite `(user_id, card_id)` FK protects card ownership. |
| `user_settings` | `timezone`, `day_start_hour`, optional `default_preset_id`, `version`; PK is `user_id`. |

Daily-slot accounting deliberately has **no counter table**. `claim_daily_slot` counts
matching committed logs by stored `study_day` plus reservations made inside the current
transaction. `BEGIN IMMEDIATE` serializes the count-with-reservation across transactions,
and a rollback releases the reservation. The counting query is a single helper
(`_count_slot_logs`) with a marked extension point for the session slice to exclude
`ahead`/`filtered` items via `NOT EXISTS` (ADR 0018) without changing the port.

The local profile is created lazily by `infrastructure/local_profile.py` on first use and
cached by `AppContext.local_profile_id()`. Importing the application never touches the
library, so a fresh checkout can start the server before running migrations.


## Schema conventions

- `snake_case`, plural table names, stable names (the schema is a public contract).
- UUID primary keys generated in the application, stored with SQLAlchemy `Uuid`
  (32-character hex on SQLite, native `uuid` on PostgreSQL). `review_logs.log_id`,
  `review_session_items.log_id`, and `card_presentations.review_log_id` are the deliberate
  exception: SQLite stores those three, plus `review_undo_snapshots.log_id`, as 16-byte
  BLOBs (schema 44 and 46); PostgreSQL keeps native `uuid`.
- Every user-owned table has indexed `user_id` and a foreign key to `users`.
- Timestamps are UTC-aware in the application and stored as canonical UTC. SQLite has no
  timezone type; `UtcDateTime` normalizes on write/read and rejects naive values.
  `review_logs` deliberately stores `review_time`/`created_at` as epoch microseconds and
  `study_day` as epoch days on SQLite to keep the append-only history small; PostgreSQL
  keeps native timestamp and date types.
- Date labels (study days) are stored separately from instants and never recomputed in
  SQL.
- Flexible payloads use SQLAlchemy `JSON` (not `JSONB`) and carry `schema_version` when
  they can evolve.
- Enums are short `text` with `CHECK` constraints. `review_logs.retention_source` is the
  deliberate exception: it is a one-byte code (`0=card`, `1=deck`, `2=preset`) with a
  matching check, and the mapper exposes the original strings.
- Content tables add `deleted_at` for soft deletion. `notes` and `card_definitions` also
  carry `deleted_reason` (`user`/`template`/`system`/`undo`) and a `deletion_batch_id`; only
  `user` rows are listed in the content Recycle Bin. `media_files` in the companion uses the
  same soft-delete shape: a row is hard-deleted only by an explicit purge or empty, after
  re-checking that no live note references it (ADR 0124). Content rows are hard-deleted only
  by the user-confirmed Recycle Bin purge (ADR 0152), which also erases the matching review
  history.
- `review_logs` are append-only and immutable, except for the user-confirmed content
  Recycle Bin purge (ADR 0152) and the reviewer's one-step undo (ADR 0164). Undo restores
  the card and deletes exactly one log; `review_undo_snapshots` carries the pre-review
  `due`/`last_review` copy and the recorded leech action, is replaced by the card's next
  review, and cascades away with the log. Migration `0045_review_log_compact`
  (schema 43) gives them the compact SQLite layout described above and replaces the two
  daily-statistics indexes with one `(user_id, preset_id, study_day, state_before, rating)`
  index; the history index remains. Migration `0046_review_log_id_blob` (schema 44) stores
  `review_logs.log_id`, `review_session_items.log_id`, and
  `card_presentations.review_log_id` as 16-byte BLOBs on SQLite; PostgreSQL keeps native
  UUIDs and only bumps the schema version.
- Composite `(user_id, target_id)` foreign keys prevent cross-user references. The
  companion cannot use a cross-database FK, so media ownership is enforced by every query
  and by the content service's reference check.

## Interoperability contract

`library_meta` has exactly one row: `library_id`, `schema_version`, `app_version`,
`created_at`. Other applications should read `schema_version` before reading data.

The companion store is a separate contract: read `media_meta.schema_version` before reading
`media_files`, and compare `media_meta.library_id` with the main `library_meta.library_id`
before pairing the files.

Documented, non-private tables and columns are the contract. JSON columns are documented
per column and versioned. Do not rename or repurpose a public column without a schema
version bump and migration.

## Slice 2 content tables

The content vocabulary is fixed by ADR 0031: notes are divided by note types, each note
type presents content through one or more templates, each template creates one card
type, and each card is one repetition unit that owns its repetition data.

Migration `0003_content` adds authored content and app-owned metadata. Built-in note
types are seeded with stable IDs from `modules/content/note_types.py`. They are shared
library rows; per-user renames and LaTeX options live in `note_type_user_prefs`, and
custom note types are `note_types` rows owned by one profile (ADR 0030).

| Area | Tables |
|---|---|
| Documents | `documents` (`document_id` PK, `user_id` FK, `title` `String(200)`, `body` Markdown `Text`, `context` `Text` default `""`, `summary` Markdown `Text` default `""`, `comments` Markdown `Text` default `""`, `source` `Text` default `""`, nullable `folder_id` FK `document_folders.folder_id` `SET NULL`, nullable `deleted_at`, `created_at`, `updated_at`; unique `(user_id, document_id)`, indexes on `(user_id, deleted_at)`, `(user_id, updated_at)`, and `(user_id, folder_id)`), `document_tags` (`user_id` FK `users` RESTRICT, `document_id` FK `documents` CASCADE, `tag` `String(512)`, PK `(document_id, tag)`, index `(user_id, tag)`), `document_folders` (`folder_id` PK, `user_id` FK `users` RESTRICT, nullable self-referencing `parent_id` within the same user (`RESTRICT`), `name` `String(200)`, `position` `Integer` >= 0, `created_at`, `updated_at`; unique `(user_id, folder_id)`, indexes on `(user_id, parent_id)` and `(user_id, updated_at)`). Document-owned tags are separate from `tags`/`note_tags`; document folders are separate from `decks` and never share rows. Standalone ad hoc Markdown; not notes, not cards, no scheduling/search/export rows. Soft delete of documents feeds the content Recycle Bin; deleting a folder moves its contents to the parent. Migrations `0072_documents` (schema 69), `0073_document_details` (schema 70), `0074_document_folders` (schema 71), and `0076_document_comments` (schema 73). |
| Fast Add suggestions | `suggestion_settings` (one row per user; `max_tags` 4–10 default 7, `tag_min_similarity` 0.20–1.00 default 0.30, `max_decks` 2–8 default 4, `deck_min_similarity` 0.20–1.00 default 0.30). Missing rows use service defaults; not exported. |
| Browser panel | `browser_settings` (one row per user; `editor_open` default false). Missing rows use the service default; not exported. Dock and size stay browser-local. |
| Revision Simulator defaults | `revision_simulator_defaults` (composite PK `(user_id, source)` with `source` in `profile`/`synthetic`; `config` JSON, `config_schema_version` default 1, `updated_at`). One saved scenario per user and data source; a missing row means the shipped/profile-derived defaults (ADR 0226). |
| Note types | `note_types` (`user_id` NULL for built-ins, `sort_field_ordinal`, `allows_multiple_correct`, `quick_add`), `note_type_fields` (name, type, required, description, font, size, and the five field flags), `card_templates` (render spec JSON, soft-deletable templates), `note_type_user_prefs` (per-user name/LaTeX overrides, hidden flag, multi-answer and quick-add overrides). |
| Authoring | `notes` (versioned `fields` JSON; a stable `guid` unique per user — UUID v7 for new notes; a canonical SHA-256 `content_hash` and master `revision`; Multiple Choice uses `front`, `choice_1…choice_12`, `correct`), `note_options` (a synchronized mirror for Multiple Choice, one row per non-empty choice field with an immutable number-based position), `card_definitions` (the card's content binding: note + template + ordinal, linked to its FSRS card; one active binding per note/template/ordinal is enforced by a partial unique index over non-deleted rows, so a converted note may keep earlier soft-deleted bindings; `notes` and `card_definitions` carry nullable `deleted_reason` and `deletion_batch_id` for the content Recycle Bin, and both have a `(user_id, deleted_at)` index), `tags` (normalized full names; `::` encodes tag hierarchy; `name` is `String(512)` and `name_fold` is `Text`; a tag is at most 512 characters, a note at most 1,000 tags and 64 KiB of tags), `note_tags`. Migration `0044_long_note_tags` (schema 42) widened both tag columns. |
| Taxonomy | `decks` (self-referencing hierarchy via `parent_id`, single-segment `name`, `position` for sibling order, preset, nullable retention override, branch importance in integer tenths 10–99 (1.0–9.9) default 50, nullable `new_per_day`/`reviews_per_day` overrides, soft delete). Notes always point at a real deck; the tree root is grouping only. The UI resolves `Parent::Child` input paths into parent rows. |
| Deck daily limits | `decks.new_per_day` / `decks.reviews_per_day` are persistent overrides (NULL = inherit the deck's preset). `deck_daily_limits_today` stores ephemeral per-deck caps keyed by `(user_id, deck_id, study_day)` with nullable new/review values; rows are ignored after the day advances and are not exported. The deck's preset is `decks.preset_id`, which may differ from an individual card's preset. |
| Importance | `importance_labels` (one row per `(user_id, tier)` with label up to 40 characters and value in integer tenths 1–99; checks for tier 1–3, value, and non-empty label; defaults Vital 90, High-Yield 50, Testable 20), `card_importance` (explicit card overrides only; PK `(user_id, card_id)`, tier 1–3), `notes.importance` (nullable tier 1–3). |
| Retention scopes | `groups` (versioned filter JSON, kind `dynamic`/`snapshot`, retention override), `group_members`. |
| Weighted review | `weight_profiles`, `weight_profile_decks` (integer tenths 0–1000). |
| Assistant proposals | `assistant_proposal_batches` (user, client request id, kind, status, title, source provider/model, timestamps), `assistant_proposal_items` (ordinal, kind, status, target note/deck/note-type ids, payload, validation, before/result JSON, content hash), `assistant_proposal_events` (insert-only audit: event, item, actor detail, timestamp). Migration `0023_assistant_proposals`; the AI Inbox reads these tables, and approval applies notes through the content service in the same transaction. Tag proposals reuse the same tables: the item payload carries the resolved note ids, mode, and uniform tags; approval writes tags, hashes, and revisions in one transaction and stores before/after tag maps for undo. |
| Retrieval index | Desktop: a derived sidecar beside the library, `<library>.assistant-index.sqlite`, with one row per note (`user_id`, `note_id`, `model_id`, `content_hash`, float32 vector, updated time). It is a rebuildable cache, not canonical data, and backups do not include it. Hosted: `retrieval_documents` in the library (migration `0024_retrieval_documents`, PostgreSQL only), user-scoped with a portable `LargeBinary` vector. |
| Automation tokens | `automation_tokens` (hashed raw token, prefix, name, comma-separated `read`/`propose` scopes, expiry, last-used, revoked), `automation_token_events` (append-only `created`/`call`/`denied`/`revoked` audit with endpoint and detail). Migration `0025_automation_tokens`; the external bridge accepts only these tokens, never API/session or desktop launch tokens. |
| Preset optimization | `preset_optimizations` (append-only audit: preset versions before/after, review and card counts, duration, old and new 21-parameter vectors, time). Migration `0009_preset_optimization`. |
| Preset options | `preset_options` (versioned leech threshold/action, timer and auto-advance settings, the five display-order values, the three sibling-burying switches, the new-cards-ignore-review-limit switch, the limits-start-from-top switch, and the reschedule-on-change switch). Migrations `0010_preset_options_and_suspensions`, `0068_burying_options_and_provenance`, `0069_new_cards_ignore_review_limit`, `0070_limits_start_from_top`, and `0071_preset_reschedule_on_change`. |
| Suspension | `card_suspensions` (user + card key, reason `manual`/`leech`, suspended time). Suspended cards are excluded from normal, weighted, and ahead queues. Migration `0010`. |
| Branch importance | `decks.branch_importance_tenths` (integer tenths 10–99, i.e. 1.0–9.9, default 50; renamed from `priority_weight` by migration `0057_importance_tiers`); used only for single-deck scope ordering as the first-level branch multiplier. Migration `0011_deck_priority_weight` originally added the 0–100 column. |

Rules enforced by the module:

- Note creation generates every card the note type's templates call for (template-driven
  since ADR 0030: Basic 1, Basic (and reversed) 2, Basic (optional reversed) 1 or 2
  depending on `add_reverse`, Cloze one per authored ordinal, Multiple Choice 1) and
  commits note, options, tags, card definitions, and FSRS cards in one transaction. A
  note tier is resolved at read time; explicit per-card overrides are
  written to `card_importance`.
- Editing fields, options, or tags never changes FSRS memory state. A deck move updates
  each card's `preset_id` (scheduling configuration) but keeps due/stability/difficulty.
- Editing cloze text reconciles cards by ordinal: retained ordinals keep their FSRS card,
  new ordinals get a new card, removed ordinals are soft-deleted.
- Image Occlusion parses the `occlusion` mask document and creates one card per shape
  group (or one card for Hide All/Reveal All), reconciling by template ordinal; text and
  arrow annotations are skipped, and the `image` field must contain a `media:<uuid>`
  reference (ADR 0108).
- Notes and their card bindings (`card_definitions`) use soft deletion (`deleted_at`).
  A user delete also stamps `deleted_reason='user'` and one `deletion_batch_id` on the note
  and the cards deleted with it; template removal, automatic reconciliation, and assistant
  undo use their own reasons and never appear in the bin. The FSRS card rows remain so
  review logs stay append-only; session composition filters through active card
  definitions. A user-confirmed purge from the Recycle Bin (ADR 0152) is the single
  exception: it removes the content, definitions, FSRS cards, review logs, presentations,
  session items, planned-review rows, and card-side state in one transaction.
- Retention resolution is card > nearest deck/subdeck override > preset
  (`EffectiveConfigResolver`). Group and temporary-session overrides arrive with sessions.
- Field-based Multiple Choice authors `front`, `choice_1…choice_12`, `correct`, and an
  optional `explanation`. The built-in ships `choice_1…choice_6`; a clone may add up to
  twelve. Choices are discovered from the field names and `correct` uses numeric-slot
  letters (`choice_5` = e, up to `l`). `note_options` is a
  mirror with one row per non-empty choice
  (`position = choice number - 1`); sparse positions are allowed, and refilled slots revive
  their row rather than taking a new free
  position, so presentation IDs and history stay stable. The template may use the virtual
  `{{choices}}`/`{{correct_answers}}` tokens, which are computed on every render and never
  stored (ADR 0050, ADR 0128); the label before the letters is template text, and
  `explanation` is an ordinary field. Legacy custom MC types still allow 2–8 options with
  the old free-position allocator.
- The default preset, deck, settings row, and importance labels are created lazily by
  `ContentService.ensure_defaults` on the first content request.



## Slice 3 session tables

Migration `0004_sessions` adds the session pair used by normal sessions and reused by
weighted, ahead, and filtered modes later.

| Table | Notes |
|---|---|
| `review_sessions` | `session_id`, `user_id`, `mode`, `allow_ahead`, versioned `scope_json` and `settings_json`, `seed`, `target_count`, `coverage_json`, `queue_as_of`, `status` (`active`/`paused`/`ended`/`abandoned`), `ended_reason`, timestamps, and nullable `deleted_at` for the recycle bin. Partial unique index `uq_review_sessions_active_user` on `(user_id) WHERE status = 'active'`; `ix_review_sessions_user_id_deleted_at` serves the bin list. Deleted sessions keep their item rows and logs (ADR 0081). |
| `review_session_items` | `item_id`, `session_id`, `card_id`, `source_kind`, `status` (`planned`/`reviewed`/`skipped`), nullable `log_id` (16-byte BLOB on SQLite, native UUID on PostgreSQL), `ordinal`, `original_due`, stored `study_day`, timestamps. Unique `(session_id, ordinal)`, `(session_id, card_id)`, and `(user_id, log_id)`. |
| `review_undo_snapshots` | One row per card's latest review: `log_id` (PK), `user_id`, `card_id`, `due_before`, nullable `last_review_before`, nullable `leech_action` (`suspend`/`tag`/`tag_present`), `created_at`. Unique `(user_id, card_id)`; composite FKs cascade from the log and card. It is internal undo state, never exported, and is replaced by the card's next review (ADR 0164). |

Rules enforced by the module:

- Start is one transaction: an existing active session becomes `paused` (never
  `abandoned`), then the new session and all planned items are inserted. The partial index
  rejects a concurrent second active session.
- Normal planning applies the per-preset new/review allowances from stored study-day
  counts; learning/relearning cards bypass them. Session-level limit overrides are
  optional. Soft-deleted content is excluded through active card definitions.
- Ordering and seeded randomization are pure functions (`modules/sessions/queue.py`);
  the selected set never changes. Tier a (highest importance) sorts first; learning stays
  first.
- A review submission uses a session-aware UnitOfWork whose commit hook marks the item
  `reviewed`, links the review log, and ends the session as `completed` when no planned
  items remain. The hook runs in the same transaction as the card update and log append.
- A supplied `review_log_id` makes retries idempotent; the `fsrs_core` idempotency path
  returns before commit, so the existing item link stays intact.
- Weighted sessions reuse these tables: `mode='weighted'`, `target_count`, source kind
  `weighted`, and `coverage_json` storing the requested/effective target, per-deck
  allocation/shortfall, and learning cards outside the allocation. Resolved weights and
  the optional weight-profile ID are stored in `settings_json` for audit. No new table is
  required.
- Ahead items use `source_kind='ahead'`; filtered sessions use `mode='filtered'` and
  `source_kind='filtered'`. `original_due` preserves the pre-review due, and
  `coverage_json` records ahead horizon/counts. A session-scoped UnitOfWork can bypass
  `claim_daily_slot`; normal/weighted claims exclude logs whose session item kind is
  `ahead`/`filtered` through `NOT EXISTS`, so early/filtered work never consumes the normal
  allowance.
- `mode='optimizer'` and `source_kind='optimizer'` remain valid CHECK values for read
  compatibility (migration `0052`), but no code path creates them; migration `0065` deletes
  every existing optimizer row. Normal, weighted, filtered, and ahead sessions are unchanged.
- Starting a filtered session pauses the active session; filtered sessions cover every
  matching card except NEW by default. Ahead eligibility is `now < due < end_of_local_day`
  and never includes overdue cards.

## Slice 4 presentation tables

Migration `0005_presentations` adds:

| Table | Notes |
|---|---|
| `card_presentations` | `presentation_id`, `user_id`, `card_id`, nullable pre-generated `review_log_id` (16-byte BLOB on SQLite, native UUID on PostgreSQL; unique per user when present), `created_at`, `served_at`, `answered_at`, `selected_option_id`, `is_correct`. |
| `card_presentation_options` | Display order and an audit snapshot: `presentation_id`, `option_id`, `display_position`, `text`, `is_correct`, `selected`. Unique `(presentation_id, option_id)` and `(presentation_id, display_position)`; display position 0–11. `selected` records the learner's set for multi-answer Multiple Choice. |

Rules:

- Serving persists the presentation and its shuffled option order before returning it;
  correctness is hidden until the answer is recorded.
- The previous completed presentation constrains the new order: no carried option may keep
  its position. Rejection sampling is bounded and a one-step rotation is the guaranteed
  fallback (two options therefore swap).
- Option text and correctness flags are snapshotted, so completed presentations remain
  auditable after authoring edits.
- Answering records the selection and correctness without touching FSRS. Editing options
  after serving makes an unanswered presentation stale (`note_options.updated_at` compared
  with `served_at`); the answer endpoint rejects it. A rating submission links the answered
  presentation to the review log in the same transaction as the card update.
- Correctness never selects a rating; the learner still rates AGAIN/HARD/GOOD/EASY.

## Retired exam planner tables

Migrations `0051`–`0054` created `exam_plans` and `exam_grade_models` for the old exam
planner. Migration `0065_retire_exam_planner` deletes every optimizer session and its items,
drops `exam_grade_models` then `exam_plans`, and bumps `library_meta.schema_version` to
**63**. Review logs and every normal/weighted/filtered session remain. The widened
`review_sessions.mode` / `review_session_items.source_kind` checks from `0052` are kept:
rebuilding the tables to narrow them would be destructive for a cosmetic change. The
Revision Simulator stores no plan, result, or job in the database (ADR 0225): the job
registry is in memory and results are exported by the user. It does store one
saved-default preference row per user and data source (ADR 0226). The Revision Scheduler
stores nothing (ADR 0223).

## Slice 9 auth table

Migration `0007_auth` adds `api_tokens`: `token_id`, user-scoped `user_id`, a unique
SHA-256 `token_hash`, label, `created_at`, and nullable `revoked_at`. Raw tokens are never
stored. The management scripts insert users and tokens; the API resolves active tokens to a
user and returns 401 otherwise. `AUTH_MODE=local` keeps the desktop local-profile path, but
the packaged desktop launcher sets `FSRS_API_TOKEN`: local-mode business endpoints then
require that per-launch bearer token while `/health` stays unauthenticated.

## Slice 11 identity

Migration `0008_identity` adds hosted accounts and token expiry:

| Column | Notes |
|---|---|
| `users.email` | Nullable, normalized to lowercase by the application; unique where non-null (`uq_users_email`). Local profiles and legacy users keep `NULL`. |
| `users.password_hash` | Nullable Argon2id encoded hash. Never a SHA-256 token hash. |
| `users.is_active` | Non-null, server default true; token resolution requires an active user. |
| `api_tokens.expires_at` | Nullable UTC instant. Login tokens always expire; management tokens may omit expiry. |

Token resolution joins `users` and accepts only unrevoked, unexpired tokens belonging to an
active user. Login/registration rate limiting is in-process, not stored in the database.
There is no email verification or email-based reset; an operator resets a password with
`scripts/reset_password.py`, which updates the hash and revokes all of that user's tokens.
Downgrading `0008_identity` drops these columns and destroys credentials and expiries.

## Card actions

Migration `0012_card_actions` adds two app-owned tables. Neither modifies the `fsrs_core`
`cards` table.

| Table | Columns | Notes |
|---|---|---|
| `card_flags` | `user_id`, `card_id`, `flag`, `updated_at` | Primary key `(user_id, card_id)`; `flag` is 1–7; clearing deletes the row. Cascades with the card. |
| `card_burials` | `user_id`, `card_id`, `buried_at`, `until_day`, `reason`, `source_log_id` | Primary key `(user_id, card_id)`; `until_day` is an ISO study day (`String(10)`). The card is hidden while `until_day` is later than the user's current study day. `reason` is `manual` or `auto`; automatic rows carry the causing review in `source_log_id`, and deleting that review cascades away exactly its automatic burials. Manual burials have no source and are never replaced by an automatic one. Cascades with the card. Migration `0068_burying_options_and_provenance`. |
| `card_skips` | `user_id`, `card_id`, `study_day`, `after_grade_count`, `created_at` | Primary key `(user_id, card_id)`; `study_day` is an ISO study day (`String(10)`). The card is deferred from today's queues while `study_day` matches the current study day and the user's review-log count for that day is below `after_grade_count`; the row expires at day rollover and never changes card state or due. Cascades with the card. Migration `0075_card_skips`. |

Reset and set-due-date write the FSRS card through the card repository with its version as
the compare-and-set guard; review logs are never rewritten. The note editor's Retention
control writes each card's existing `retention_override`; there is no note-level retention
row. Note suspension reuses `card_suspensions`; note burial inserts a row per active card. These app-level actions are
not part of JSON/CSV export (like `card_suspensions`).

`retention_options` (added by `0013_retention_options`) stores one to five whole
percentages per user (`user_id`, `position` 1–5, `retention` 0.80–0.97). When a user has no
rows, the API returns the defaults 80, 85, 90, 95, 97. The list is edited in Settings and
drives the Card properties menu's Retention choices; the settings API exposes it as
`retention_options`.

`review_rating_keys` (added by `0017_review_rating_keys`) stores one single-character key
per user and rating (`user_id`, `rating` 1–4, `key`, at most 8 characters in the column but
validated to one). When a user has no rows, the API returns Anki's default mapping
`1 → "1"`, `2 → "2"`, `3 → "3"`, `4 → "4"`. The settings API exposes it as `rating_keys`
(a rating-to-key object); the Review pane uses it for the rating shortcuts, and Settings
edits it. Enter and Space are not stored — they always submit Good.

## Import and export

ADR 0156 defines the unified surface, mixed positional delimited text, the import report
registry, and notes/cards table exports. ADR 0157 defines `.fszc` v2, app export, `partNN`
split sets, and atomic set import. ADR 0160 restricts delimited fields to Tab or Pipe and
makes comma the tag-list separator with quoting. ADR 0011 defines import/export scope; 0052
and 0053 define identity; 0048, 0054, 0055, 0151, 0153, 0154, and 0155 define the surviving
delimited, archive, and deck semantics. ADR 0170 adds an optional `rsd` condition to a
search scope so an export can follow the Browser's derived RSD filter; it is stored in the
request body only, never in a table. No schema change is required: the main schema stays
60 and the media companion stays 6.

- **Mixed positional delimited text** (ADRs 0156, 0160): one row per note. Fields use Tab or
  Pipe; a comma is always a tag-list boundary, never a field boundary. `field_columns` holds 0-based
  source-column indices aligned with the row's note type; a per-row note-type column and deck
  column resolve the target, and missing deck paths are created inside the same unit of work.
  Six special columns are excluded from field numbering: note type, deck, tags, GUID,
  importance, and retention. The note-type cell carries the display name; resolution accepts a
  key or name, and an old generated key is resolved by its base key or normalized display
  name (including an `(imported)` copy). An unknown note type is a row error, so the rest of
  the file still imports and the failed rows keep the type label. Header names only suggest
  the mapping; the request sends column indices. Optional `#key:value` lines declare the
  separator (Tab or Pipe), note type, deck, tags, columns, HTML, and special-column numbers.
  Tag lists use commas; a tag containing a comma, quote, or line break is double-quoted with
  internal quotes doubled, and `::` nesting is literal. Importance accepts a tier letter
  (`a`/`b`/`c`), a configured label, or 1–3, and a blank cell inherits; retention accepts
  `90`, `90%`, or `0.90`. Existing notes are Update, Preserve (the former `ignore`), or
  Duplicate; in Duplicate mode an existing supplied GUID is skipped and a new note gets a
  fresh GUID. Files are UTF-8/BOM tolerant with comments, RFC-style quoting, Tab/Pipe
  detection, padded short rows, ignored extra cells, skipped blank lines, and a 200-column
  display cap. An
  empty first field is a row error. The shared engine supports a **single-transaction** mode:
  one unit of work, per-row savepoints, and a full rollback on cancel or a fatal error. The
  delimited import endpoint also accepts `deck_path`, `create_missing_decks`, `progress_id`, and
  the CSV progress/cancel aliases.
- **Import reports** (ADR 0156): `ImportReportRegistry` is user-scoped, in-memory, bounded by
  entry count and detail count, and expiring. It stores the complete detail log for a run and
  returns exact New/Updated/Skipped/Failed counts, up to 200 detail rows per group, group note
  IDs and totals, and a `report_id`. `GET /v1/import/reports/{id}` serves the stored report;
  `GET /v1/import/reports/{id}/log.csv` serves the full log with columns
  `row, action, note_id, guid, note_type, deck, code, message`. Archive and container imports
  also carry format/mode/media/source counts for the summary.
- **Library JSON** (`format: "fsrs-cards"`, `format_version: 3`) is the full portable document
  and remains an API-only contract: note types by key, note-type prefs, decks by path, notes
  by GUID, cards and review logs, per-card `card_importance` and global `importance_labels`,
  groups, weight profiles, sessions, and settings. Deck rows carry
  `branch_importance_tenths`; note rows carry `importance`. Export omits the retired deck
  `default_importance_tier`, and a v3 import ignores it if present.
  Notes and card definitions carry optional `deleted_reason` and
  `deletion_batch_id`, so a restore keeps content Recycle Bin membership. **Restore** requires
  an empty content library, preserves scheduling and history, validates notes against their
  note types and cards/logs against `fsrs_core`, and is one transaction. **Merge** creates
  missing custom note types and deck paths, generates fresh cards, and ignores scheduling,
  history, sessions, groups, profiles, settings, and presets with a warning. The old
  `format_version: 1` payload is rejected; v2 and v3 are read. A v2 payload's old priority
  values are discarded, resetting those cards to tier c; a v3 note with no `importance`
  field inherits. The UI no longer offers Library JSON
  import or export; automation and the assistant record workflow still use the routes.
- **Identity:** `notes.guid` is a non-null string, unique per user. New application notes use
  a UUID v7 (canonical text, `modules/content/identifiers.py`); importer-supplied and legacy
  GUIDs are preserved. Import matches a supplied GUID first (authoritative, same note type,
  across decks), otherwise the note type's first field normalized (NFC, trim, collapse
  whitespace, case-fold) within the match scope. If the GUID exists under a
  **definition-compatible** note type (same field names and template keys), the row updates
  that note under its own type; the note type never changes. An incompatible existing type
  remains a GUID conflict. `Update` merges mapped fields and preserves deck/cards/FSRS state;
  `Preserve` skips; `Duplicate` always creates a new note with a fresh GUID and skips an
  existing supplied GUID. A changed first field in a GUID-less file becomes a new note.
- **Versions:** `notes.revision` starts at 1 and increments only when the canonical
  `notes.content_hash` changes. The hash is SHA-256 over a versioned allowlist: note type key,
  fields sorted by name with NFC values, and sorted normalized tags. Deck, importance, retention,
  card state, and review history are excluded. Library JSON carries `note_guid`, `revision`,
  and `content_hash`; the notes table carries `note_guid`; the cards table and the import log
  carry neither. A stale base revision with different content is a row error. See ADR 0053
  and `docs/architecture/synchronization.md`.
- **Media:** field text carries `media:<uuid>` references in delimited text and Library JSON. Media
  bytes are not part of those documents, so a reference without its companion store renders
  the alt-text fallback. Desktop snapshots pair the companion (see
  [Backups and restore](#backups-and-restore)). `.fsz`, `.fszd`, and `.fszc` carry referenced
  media bytes, tags, and descriptions; ingestion deduplicates by SHA-256 per user, restores
  Recycle Bin rows, and refreshes the index once per batch. Container and archive paths are
  rewritten from `asset:<container-path>` to `media:<uuid>`.
- **Full collection archive (`.fsz`, ADR 0151):** a ZIP with `manifest.json`, a `sections/`
  folder holding one JSON array per user-owned table (large tables chunked), and a
  content-addressed `media/<sha256>.<ext>` folder. `ARCHIVE_FORMAT_VERSION` is **3**; v1/v2
  archives stay readable, but their old priority values are discarded and the affected cards
  reset to tier c with a reported count. A v3 note with no importance field inherits. `full` mode carries every non-secret
  table: the Library JSON content plus card flags/suspensions/burials/schedule changes,
  preset options and optimization history, retention/rating/browser/suggestion preferences,
  presentations, and assistant proposal history. It keeps soft-deleted
  notes, cards, and decks, including the Recycle Bin `deleted_reason`/`deletion_batch_id`
  fields. `fresh` mode carries note types, decks, tags, active notes, cards as new, and
  referenced media, with presets/settings reset to `fsrs_core` defaults. `users`,
  `api_tokens`, `automation_tokens`, `library_meta`, `media_meta`, `backup_settings`, and
  derived search/browser/retrieval tables are never written. Import validates the manifest,
  section allowlist, sizes, checksums, duplicate IDs, and paths before writing; `restore`
  requires an empty library, preserves internal IDs and media UUIDs, and is one main-library
  transaction; `merge` is content-only and remaps colliding media UUIDs by SHA-256. Merge
  supports If newer / Always / Never for notes and note types, safe note-type copy-on-
  difference, same-path deck merging, and optional preset omission with target-default
  remapping. A Restore-only **Import learning progress** toggle creates fresh cards and drops
  history when off.
- **Deck archive (`.fszd`, ADR 0155):** the same ZIP layout, section registry, checksums, and
  import engine as `.fsz`, with `kind: "deck" | "notes"` and a `scope` object in the manifest.
  A deck scope selects the subtree or exact deck, its ancestors, and empty subdecks; a notes
  scope selects an explicit note set. Only active notes, cards, and decks travel. The scoped
  dependency closure follows Library JSON scope rules, including note types/prefs, decks,
  presets, tags, cards, logs, options, importances, card actions, and presentations; groups,
  weight profiles, sessions, and assistant batches travel only when every referenced
  card/note/deck is in scope, otherwise they are omitted with a warning. `full` keeps
  scheduling/history; `fresh` uses the fresh subset with new cards and defaults.
  `POST /v1/export/fszd` and the matching inspect/import routes reuse the `.fsz` progress
  registry, caps, restore/merge transaction, and media dedupe.
- **UWorld container (`.fszc` v3, ADR 0157):** a ZIP with `manifest.json`, `note_type.json`,
  `records/*.json`, and `media/*`. `FSZC_FORMAT_VERSION` is **3**; a v2 container stays
  readable but its old `priority` is discarded and the card resets to tier c (v1 is
  rejected). A v3 record with no `importance` field inherits. The manifest
  requires `qbank_id` and `year` (a four-digit
  string or integer, normalized to a string) and forbids `source_id`; a record carrying
  `source_id` is an error. Version 1 containers are rejected. `note_type.json` is the
  authoritative `.fsznt` document; import uses it by default with safe match-or-copy and
  never overwrites a local definition, or the user may choose an existing Multiple Choice
  type. Matching compares the definition, not the display name, so a type stored earlier as
  `Name (imported)` is reused instead of copied again. Every record requires a UUID `guid` and a non-empty `question_id` field. Import adds
  `qbank::<id>` and `year::<year>` tags. `deck_path` is an optional import hint. The app
  exports version 3 from exactly one Multiple Choice type: GUID, `question_id`, fields, tags,
  importance/retention, the embedded note type, qbank/year, the deck hint, and referenced media.
  The filename is `<qbank>_<year>_<YYYYMMDD>.fszc`. Optional tags are capped at 512
  characters per tag, 1,000 tags per note, and 64 KiB of tags per note. Source fill and
  replace-source work as before: a record value and an existing note value win unless Replace
  existing source values is chosen; an omitted source preserves the existing value on Update,
  and an explicit empty string clears it. Import uses the shared `import_notes` engine with
  record-level savepoints and itself changes no schema. Any change to this container or
  `.fsznt` contract must also update the **WebScrapBook UWorld Qbank package**
  (`Wscrap_Editor/uworld-fsrs-cards-export`): its `index.html`, `CLAUDE.md`,
  `note_type.json`, samples, and `export_fszc.py` validation.
- **Split sets:** `.fszc` and `.fszd` parts are `<base>.part01.<ext>`, `<base>.part02.<ext>`,
  and so on. Every part manifest carries a `set` block with
  `format: "fsrs-cards-split-set"`, `version: 1`, `set_id`, `archive_name`, `part`, and
  `part_count`. `part01` carries the full parts table (name, size, SHA-256, format counts) and
  is written last. There is no sidecar JSON. `scripts/split_fszc.py` and
  `scripts/split_fszd.py` write this layout; whole-collection `.fsz` splitting remains
  deferred. Set import stages every part through `/v1/import/set/*`, validates the set id,
  part count and names, sizes, SHA-256, format/mode/schema, then imports once in one
  transaction. A failed part or cancel applies no set rows; media staging follows the archive
  semantics and orphaned media is cleaned by the normal unused-media path. Old sidecar sets
  are not supported for new imports.
- Imported cards are NEW and have no review history beyond the cards generated by content
  authoring, except a Library JSON or archive restore, which carries explicit card state and
  review logs. Import never fabricates reviews.
- **Library JSON export** writes the same v2 document from the current library: note types
  (including hidden ones) with `builtin` and `note_type_prefs`, decks by path, notes with GUID,
  revision, content hash, fields/tags/options, nested cards and review logs, groups, weight
  profiles, sessions, settings, and presets. It restores with the v2 importer; field-based
  Multiple Choice does not export the `note_options` mirror, so restore regenerates it from the
  note fields. `POST /v1/export/json` accepts a collection, deck (exact or subtree), search, or
  note GUID/ID scope; it keeps the selected active notes plus their dependency closure (used note
  types/prefs, decks and ancestors, referenced presets and the settings default, cards, logs,
  options, importances). Groups, weight profiles, and sessions are kept only when every member
  card/deck is in scope. A non-collection payload carries a `scope` object; the collection GET is
  unchanged. The UI no longer calls it.
- **Notes table export** (ADRs 0156, 0160): supports every scope and writes a visible header
  plus `#separator`, `#html`, `#tags column`, `#guid column`, `#importance column`,
  `#retention column`, `#note-type`, and `#deck` directives. Six optional special columns; a
  single note type uses real field names, mixed types use `Field 1`…`Field N` and force the
  note-type column. Tab is the default delimiter and Pipe is the alternative; tags use the
  comma codec. Tab writes `.tsv`/`text/tab-separated-values`, Pipe writes
  `.txt`/`text/plain`. The table round-trips into the delimited importer.
  `POST /v1/export/notes-table` returns text with `X-Export-Rows` and `X-Export-Columns`;
  `/summary` returns the counts.
- **Cards table export** (ADRs 0156, 0160): one row per active card with visible `Question`
  and `Answer` headers, Tab (default) or Pipe delimiter, and HTML on; no metadata.
  `POST /v1/export/cards-table` and `/summary`. It is presentation-only.
- **Legacy CSV export:** `POST /v1/export/csv` remains during rollout for automation clients.
  `format: "qa"` writes one note type per file, fields in ordinal order, optional
  `note_guid`, comma-separated tags, importance, and retention with a `#` header block;
  `"simple"` writes raw field columns. Fields are Tab (default) or Pipe. The UI no longer
  offers either block. The full-metadata format and its GET route were removed by ADR 0154.
- **Note type file** (`.fsznt`, `format: "fsrs-cards-note-type"`, `format_version: 1`,
  ADR 0134): a single ID-free JSON document carrying one note type's fields, field
  metadata, templates (front/back, CSS, gating, typed answer, Cloze/Image Occlusion
  bindings, Multiple Choice markers), sort field, LaTeX options, multi-answer flag, and
  Fast Add flag. Import validates the definition and inserts one `note_types` row with its
  `note_type_fields` and active `card_templates` in one unit of work. It always creates a
  custom type, never changes an existing row, and resolves a taken name with an
  `(imported)` suffix. Soft-deleted templates are not exported. No notes, cards, media,
  decks, or review history travel, and there is no schema change (main schema 64).
  The schema itself stays directly readable by other applications.

## Derived browser read model

Schema 27 (`0027_browser_search_index`) and schema 28 (`0028_browser_cards`) add
derived search structures. They are not source data and are excluded from JSON/CSV
export; restore rebuilds them.

- `note_search_fields` stores one row per note field (including fields excluded
  from bare-term search, with a `searchable` flag), the canonical and casefolded
  field name, and the raw/casefolded value. Field sort keys (`field:<name>`) outer-join
  it by note and field name and order by `field_fold`/`field_text`.
- `notes` gains `search_text_raw`, `search_text_fold`, `has_searchable_fields`,
  `sort_text`, `answer_text`, and `tags_text`. Search text frames each searchable
  field with U+001F and doubles literal delimiters, so substring and anchored
  wildcard matches cannot cross a field boundary.
- `decks.path_text`/`path_fold`, `card_templates.name_fold`, and `tags.name_fold`
  carry matching and sorting projections.
- `browser_cards` stores one row per actionable card: card state and scheduling
  values, resolved `importance_tier` and `importance_source`
  (`card`/`note`/`default`), flag/suspension/burial, deck/type/template identity, note
  fields and tags, the search/sort text, and fixed-length sort prefixes. The
  browser, sidebar counts, exports/assistant selections, and session query scopes
  read it; `infrastructure/content/browser_index.py` maintains it transactionally
  from note, card, review, tag, flag, suspension, burial, importance, definition,
  and note-type writes. Raw restore and `ContentService.rebuild_search_index`
  rebuild it. The Decks sidebar's per-deck New/Learn/Due counts do not use this
  projection: `deck_state_counts` reads `cards` with correlated `NOT EXISTS`
  checks against `card_suspensions` and `card_burials`, so suspended and buried
  cards are excluded from every count.
- Since schema 32, `browser_cards` also carries the derived metric columns:
  note-type name/fold, resolved desired retention, current interval,
  first/last review instants and study days, review-phase count, duration
  totals/count, note-average importance and its per-card tier/source breakdown, and the
  postponed count. The projection stores tiers, so label edits need no reindex. Review-derived
  values refresh from `SqlReviewLogRepository.add` because
  the core review service saves the card before appending its log.
- `card_schedule_changes` (schema 34) is an append-only event table for explicit
  postponements and advances, with a `kind` and direction; only `kind='postponed'`
  rows increment the per-card postponed count projected into `browser_cards`.
- Migrations backfill through the same projection code, run `ANALYZE` so the
  planner has statistics, and downgrade by dropping only derived data.

Text sort keys are not indexed in full (PostgreSQL btree entries are size-capped);
fixed prefixes provide indexed order while the full key preserves exact order.

## Statistics projections

Schema 60 (`0061_statistics_projections`, ADR 0209; rule version in
`0062_statistics_rule_version`, ADR 0210) adds
`statistics_review_buckets`, a derived table that lets the Overview and graphics
screens read exact aggregates instead of rescanning `review_logs`.

- **Key:** `(user_id, study_day, local_hour, rating, state_before,
  elapsed_bucket)`; **values:** `review_count` and `duration_ms_sum`.
  `elapsed_bucket` is 0 (same-day), 1 (young, 1–20 days), or 2 (mature, 21+
  days, `MATURE_THRESHOLD_DAYS`), the only elapsed distinctions the report
  makes.
- **Provenance:** `study_day` and `utc_offset_minutes` are reused exactly as the
  log wrote them, so timezone or day-start changes never rewrite history.
  `local_hour` is derived once from those stored values.
- **Maintenance:** `SqlReviewLogRepository.add` increments the bucket in the
  same unit of work as the log insert; undo decrements it and deletes an empty
  bucket; import/restore and permanent history purge rebuild the affected user
  from `review_logs` in bounded batches, in the same transaction.
- **Reads:** the unscoped Overview and the graphics daily, calendar, reviews,
  retention, hourly, and answer-button sections read buckets. Deck- and
  query-scoped requests resolve the selected notes and keep the raw-log path.
  History is scoped by the live note, not the active card binding: a note-type
  conversion soft-deletes the old binding but keeps its reviews
  (ADR 0217). Unscoped reads subtract the grouped history of logs whose note is
  no longer live; that complement is grouped in SQL, so a large Recycle Bin
  returns one row per distinct dimension tuple rather than one row per review.
- **Rule version:** `users.statistics_rule_version` records the rule set the
  buckets were built with. When it differs from `STATISTICS_RULE_VERSION`
  (bumped whenever `elapsed_bucket`, `local_hour`, or the stored dimensions
  change), unscoped reads use the exact raw log until
  `scripts/recompute_statistics.py` rebuilds the user and stamps the version.
- **Not source data:** the table is excluded from JSON/CSV export and rebuilt on
  migration or by a user rebuild after any suspected drift.

## Migrations

Alembic owns the schema. Revisions are reversible, use `render_as_batch=True` for SQLite
ALTER support, and are verified with `upgrade head` → `downgrade base` → `upgrade head`.
Tests run the same sequence against a temporary library file. `users` column changes use
direct ALTERs because most tables reference that table; every other table rewrite uses
batch mode.

The baseline is `0001_baseline`. `0002_fsrs_store` adds the `fsrs_core` scheduling tables and bumps
`library_meta.schema_version` to **2**. `0003_content` adds content, priority, group, and
weight tables, seeds the four built-in note types, and bumps to **3**. `0004_sessions` adds
review sessions/items and bumps to **4**. `0005_presentations` adds multiple-choice
presentations and bumps to **5**. `0006_planning` adds plans, versions, capacity
observations, and staleness and bumps to **6**. `0007_auth` adds API tokens and bumps to
**7**. `0008_identity` adds account credentials, active flags, and token expiry and bumps to
**8**. `0009_preset_optimization` adds optimization runs and bumps to **9**.
`0010_preset_options_and_suspensions` adds preset options and card suspensions and bumps to
**10**. `0011_deck_priority_weight` adds the deck priority weight and bumps to **11**.
`0012_card_actions` adds card flags and burials and bumps to **12**.
`0013_retention_options` adds per-user retention choices and bumps to **13**.
`0014_note_type_management` adds note-type ownership, per-user overrides, the LaTeX
options, and the two extra default note types, and bumps to **14**.
`0015_field_customization` adds field metadata columns and the browser sort field, and
bumps to **15**. `0016_template_editing` adds `card_templates.deleted_at` for removable
card types and bumps to **16**. `0017_review_rating_keys` adds the per-user rating-key
bindings and bumps to **17**. `0018_field_multiple_choice` adds the field-based Multiple
Choice shape (converting the built-in type and its notes), `allows_multiple_correct` on note
types and per-user preferences, and `card_presentation_options.selected`, and bumps to
**18**. `0019_mc_template_tokens` updates the seeded Multiple Choice template text to the
virtual-token front/back (and untouched user copies) and bumps to **19**.
`0020_note_guid` adds the non-null `notes.guid` column, backfills every existing note with a
`uuid4().hex` value, creates the unique `(user_id, guid)` index, and bumps to **20**.
`0021_note_content_hash` adds `content_hash` and `revision`, backfills every note with its canonical
hash at revision 1, and bumps to **21**. `0022_mc_explanation` inserts the built-in Multiple
Choice `explanation` field and updates only the shared built-in template answer to the
labelled form (idempotent; clones untouched), and bumps to **22**.
`0023_assistant_proposals` adds the assistant proposal batches, items, and append-only
events (schema 23); it changes no existing table. `0024_retrieval_documents` adds the
hosted `retrieval_documents` table on PostgreSQL and bumps the schema to **24** on every
dialect; SQLite keeps its vectors in the derived sidecar. `0025_automation_tokens` adds the
scoped automation token and append-only event tables and bumps to **25**.
`0026_optional_basic_back` clears the required flag on the shared built-in basic types'
`back` field (user-owned copies keep their own flags) and bumps to **26** (ADR 0074).
`0027_browser_search_index` adds the note-level search/sort projections and
`note_search_fields`, backfills them, runs `ANALYZE`, and bumps to **27** (ADR 0076).
`0028_browser_cards` adds the one-row-per-card browser projection, backfills it
through `SqlBrowserIndexRepository`, runs `ANALYZE`, and bumps to **28** (ADR 0077).
`0029_quick_add_note_types` adds the canonical and per-user quick-add flags, marks the
shared Basic and Cloze rows true, and bumps to **29** (ADR 0082). `0030_session_soft_delete` adds `review_sessions.deleted_at` and its
`(user_id, deleted_at)` index and bumps to **30** (ADR 0081); existing sessions start
non-deleted, and the downgrade drops the column and resurfaces any deleted rows in
history. `0031_quick_add_materialized_defaults` is a data-only migration: when a user
has hidden the shared Basic or Cloze by materializing it, it marks that user's copy for
Fast Add. `0032_optional_basic_copy_back` is also data-only: it clears the required
flag on `back` for user-owned basic types created before ADR 0074, so question-only
capture works on materialized copies too. Neither changes the schema version (ADR 0082).
`0033_suggestion_settings` adds per-user Fast Add suggestion settings and bumps to
**31** (ADR 0090). `0034_browser_metrics` adds the browser metric projection columns,
backfills them through `SqlBrowserIndexRepository`, runs `ANALYZE`, and bumps to **32**
(ADR 0091). `0035_card_postponements` adds the append-only postponement table, rebuilds
the projection, and bumps to **33** (ADR 0091). `0036_card_schedule_changes` renames the
postponement events to schedule changes and adds the advance/postpone direction, bumping
to **34** (ADR 0093). `0037_browser_settings` adds the per-user Browser panel settings
and bumps to **35** (ADR 0092). `0038_cloze_back_extra` adds the optional `back_extra`
field to the built-in Cloze note type and renders it below the revealed cloze on the
answer, bumping to **36** (ADR 0106); user-owned Cloze copies are untouched.
`0039_image_occlusion` seeds the built-in Image Occlusion note type (fields, template, and
the mask render spec) in existing libraries and bumps to **37** (ADR 0108); a fresh
database already seeds it from the live built-in tuple. `0040_backup_settings` adds the
per-profile backup folder and daily-retention row and bumps to **38** (ADR 0115).
`0041_backup_retention_tiers` replaces the fixed daily retention with the automatic
interval and four GFS counts and bumps to **39** (ADR 0117).
`0042_external_backup_reminders` adds the reminder preferences and tracking columns to
`backup_settings`, backfills the tracking anchor, creates default rows for existing users,
and bumps to **40** (ADR 0119). `0043_mc_twelve_choices` trims the built-in Multiple
Choice type to six choice fields, cleans its notes and option mirror, raises the
`note_options`/`card_presentation_options` position checks to 0–11, and bumps to **41**
(ADR 0128). `0044_long_note_tags` widens tag names and bumps to **42**. `0045_review_log_compact`
gives `review_logs` its compact SQLite layout, merges the daily-statistics indexes, and
bumps to **43** (ADR 0142). `0046_review_log_id_blob` stores the three connected review-log
identifiers as 16-byte SQLite BLOBs and bumps to **44** (ADR 0144). `0047_content_recycle_bin` adds `deleted_reason` and `deletion_batch_id` to `notes` and `card_definitions`, indexes `(user_id, deleted_at)`, and bumps to **45** (ADR 0152). `0048_review_undo_snapshots` adds the internal undo snapshot table and bumps to **46** (ADR 0164). `0049_uworld_qbank` seeds the built-in Uworld Qbank note type and bumps to **47**.
`0050_retire_exam_planning` drops the six planning tables and bumps to **48** (ADR 0172).
`0051_exam_plans` adds the app-owned advisory plan snapshot table and bumps to **49**
(ADR 0175). `0052_optimizer_session_mode` widens the session mode/item-kind checks and bumps
to **50** (ADR 0179). `0053_exam_plan_grade_model_provenance` adds the exam-plan grade-model
provenance columns and bumps to **51** (ADR 0190). `0054_exam_grade_models` adds the stored
aggregate grade-model table and bumps to **52** (ADR 0191). `0055_deck_daily_limits` adds
nullable per-deck new/review limits, the `deck_daily_limits_today` table, and the
`review_logs (user_id, study_day, state_before)` index, and bumps to **53** (ADR 0196).
`0056_basic_back_front_side` rewrites the shared built-in basic back templates to start
with `{{FrontSide}}` and bumps to **54** (ADR 0197).
`0057_importance_tiers` creates `importance_labels`, drops `priority_labels`, adds
`notes.importance`, replaces `card_priorities` with `card_importance` (resetting every card
to tier c), renames `decks.priority_weight` to `branch_importance_tenths` with
`max(10, min(99, old_value))` clamping (0 and 1–9 become 10, 100 becomes 99),
rebuilds the browser projection, and bumps
to **55** (ADR 0205). `0058_promote_builtin_note_types` syncs the shared Basic family,
Multiple Choice, and Uworld Qbank rows to the active library's factory definitions, adds
the `basic_user_ai_note` and `uworld_tests` built-ins, and bumps to **56** (ADR 0208).
`0059_remove_deck_default_importance` drops `decks.default_importance_tier` and its check,
rebuilds each user's browser projection before narrowing `ck_browser_cards_importance_source`
to `card`/`note`/`default`, and bumps to **57** (ADR 0206). Deck defaults are lost on
upgrade; the downgrade restores only the empty nullable column.
`0060_local_profile_unique` adds a partial unique index on `users.is_local`, enforcing the
single local profile, and bumps to **58**. `0061_statistics_projections` adds the derived
`statistics_review_buckets` table, backfills it from `review_logs` in bounded batches, and
bumps to **59** (ADR 0209); the downgrade drops the table and restores **58**.
`0062_statistics_rule_version` adds `users.statistics_rule_version` (default 1)
and bumps to **60** (ADR 0210); the downgrade drops the column and restores
**59**. `0063_card_definition_active_unique` replaces the full
`(user_id, note_id, template_id, ordinal)` uniqueness of `card_definitions`
with a partial unique index over active rows, so a note-type conversion can
return to a type it has used before, and bumps to **61** (ADR 0212); the
downgrade keeps one binding per key (active first, then the newest) and
restores the full constraint. `0064_source_field_after_back` adds the optional
`source` field to every shared built-in that lacks it, places it after `back`
(and before `add_reverse` in Basic (optional reversed card)), appends
`{{source}}` to the shared back templates, and bumps to **62** (ADR 0213); the
cloze and image-occlusion renderers append the source after the generated
answer. User-owned copies are not rewritten. The downgrade removes the added
fields and restores the previous template text. `0065_retire_exam_planner` deletes
optimizer sessions and drops both planner tables, and bumps to **63** (ADR 0215); the
downgrade recreates the empty tables. `0066_revision_simulator_defaults` adds the
per-user saved-default table and bumps to **64** (ADR 0226); the downgrade drops the table
and restores **63**. `0067_note_field_headings` is data-only: it removes the manual
`<h2>Note:</h2>` / `<h2>AI Note:</h2>` headings from the shared UWorld Qbank back template
when the row still holds the old text, and leaves user-owned copies and
`library_meta.schema_version` at **64**; the downgrade restores the headings.
`0072_documents` adds the standalone user-scoped `documents` table (title, Markdown
body, soft-delete timestamp, timestamps) and bumps to **69** (ADR 0259); the downgrade
drops it and restores **68**. `0073_document_details` adds the `documents.context`,
`documents.summary`, and `documents.source` columns (not null, default `''`) and the
user-scoped `document_tags` table, bumping to **70** (ADR 0260); the downgrade drops the
tags table and columns and restores **69**. `0074_document_folders` adds the user-scoped
`document_folders` tree and nullable `documents.folder_id` (FK `SET NULL`), bumping to
**71** (ADR 0261); the downgrade drops the column and table and restores **70**.
`0075_card_skips` adds the user-scoped `card_skips` table, bumping to **72** (ADR 0262); its downgrade drops it and restores **71**. `0076_document_comments` adds the non-null `documents.comments` Markdown column (default `''`), bumping to **73** (ADR 0280); its downgrade drops the column and restores **72**.
Each downgrade reverses its changes and restores the previous version. All
revisions round-trip through `upgrade head → downgrade base → upgrade head`
in tests and against the development library. The packaged desktop sidecar also migrates on
startup and refuses a library newer than the shared `EXPECTED_SCHEMA_VERSION` (currently 73);
that constant must be bumped with each schema version. The desktop fast path additionally
compares `alembic_version.version_num` with `EXPECTED_ALEMBIC_REVISION`, so that constant
must be bumped with **every** revision, including data-only ones that do not change the
schema version (ADR 0120).

The media companion is deliberately outside this chain: its schema is created,
migrated, and version-checked by `infrastructure/media/store.py`
(`media_meta.schema_version = 7`), so it consumes no Alembic revision. Schema 7 adds
`image/svg+xml` to the `media_files` MIME check; schema 6 added
`media_files.description` (nullable text). Versions 2–6 rebuild the table in place.

## PostgreSQL portability

| Concern | SQLite now | PostgreSQL later |
|---|---|---|
| Types | `Uuid`, `DateTime`, `String`, `Text`, `Integer`, `Float`, `Boolean`, `JSON` | Same SQLAlchemy types; `JSON` maps to `JSONB` if desired |
| Transactions | WAL, busy timeout, `BEGIN IMMEDIATE` for writes | Row locks; claims lock the user's settings row before counting |
| Daily slots | Atomic log count inside `BEGIN IMMEDIATE`, excluding ahead/filtered tags | `SELECT ... FOR UPDATE` on the user settings row, then the same count/exclusion |
| Cursors | `(timestamp, id)` tuple comparison | Native row-value comparison |
| Session weights | Integer tenths 0–1000 | Same integer type; no floating arithmetic |
| Partial unique index | Supported (`WHERE status='active'`) | Supported |
| Media | `library.media.sqlite` metadata + `library.media/` files | `media_files` BLOB in the main DB (or `MEDIA_DATABASE_URL`); `pg_dump` covers it |
| Migrations | Batch mode | Native ALTER |
| Tests | `run_store_contract` plus SQLite concurrency tests | Same contract plus PostgreSQL concurrency tests |

Domain and application code never see SQL. The adapter swap is a URL plus a migration
branch; business rules stay unchanged.

## Rules for adapters

- Map storage errors to `fsrs_core.kernel.errors`; never leak SQL/ORM exceptions.
- `Card.version`, `Preset.version`, and `UserSettings.version` are compare-and-set locks.
- Roll back the whole UnitOfWork on any failure.
- Do not call `fsrs_core._native` or py-fsrs directly, or use `Card.to_dict`/`from_dict`
  or `Scheduler.reschedule_card`.
- `claim_daily_slot` counts matching logs plus in-transaction reservations inside
  `BEGIN IMMEDIATE`. For normal/weighted submissions it will exclude logs tagged
  `ahead`/`filtered` via `review_session_items`; the contract suite has no tags and remains
  green.
- `count_reviews` and `count_new_introduced` keep their contract semantics (all matching
  logs); session display counts are computed by the app’s `SessionQueueService`.
- Statistics breakdowns by session-item kind are app-owned queries over
  `review_session_items`; `StatsService` cannot filter by tag.
