---
title: "0151 — Full collection archive (.fsz)"
summary: "Add a media-inclusive, section-based .fsz collection archive with full and fresh export modes, plus restore and merge import, without replacing the SQLite backup path."
status: "Accepted"
date: "2026-11-17"
---

# 0151 — Full collection archive (.fsz)

- **Status:** Accepted
- **Date:** 2026-11-17
- **Amended:** 2026-11-19 — the archive engine is unchanged; the unified export surface and split policy are defined by ADRs 0156 and 0157.
- **Amends:** 0011 (import/export scope), 0052 (import formats), 0053 (note identity and
  content hashing), 0054 (Library JSON v2), 0055 (scoped export levels), 0105 and 0129
  (media bytes excluded from standard exports), 0115 and 0116 (portable backup folders),
  0125 (`.fszc` import), 0134 (`.fsznt` note-type transfer).
- **Related:** 0117 (tiered automatic backups), 0119 (external backup reminders),
  0138 (workstream ownership).

## Context

Library JSON v2 is the collection exchange document: it restores note types, decks, notes,
cards, review logs, presets, settings, groups and sessions. It is deliberately media-free
and omits card actions, presentations, plans, assistant proposal history and several
preference tables. The only media-inclusive copy is the desktop backup and portable folder,
which is a raw SQLite snapshot plus a media companion; it cannot move a collection into a
fresh install as a single portable file, and its restore path is desktop-only.

The owner needs one archive that (a) preserves a complete collection for archival and for
moving to another install, and (b) can be given to someone else with all repetition data
stripped so they start from the same content with fresh cards.

## Decision

- **New `.fsz` archive**, a ZIP container with `manifest.json`, a `sections/` folder holding
  one JSON array per table (large tables chunked), and a content-addressed `media/` folder.
  It is unencrypted and inspectable. `format: "fsrs-cards-archive"`, `format_version: 1`.
- **Two export modes.**
  - `full` carries every non-secret, non-derived user row plus referenced media bytes by
    default. It keeps soft-deleted notes and cards so the Recycle Bin survives a restore.
  - `fresh` carries notes, cards as new cards, note types and preferences, decks, tags,
    referenced media, media tags and media descriptions. It drops review logs, FSRS state,
    due dates, sessions, presentations, plans, assistant proposals, priorities, groups,
    weight profiles, flags, suspensions, burials and schedule changes, and resets presets,
    FSRS parameters and settings to fsrs_core defaults.
- **Media bytes are included only in `.fsz`.** Standard CSV, Notes JSON and Library JSON
  exports stay media-free. `.fsz` does not replace the SQLite backup, the portable folder,
  or the external-backup reminder; those remain the recovery path.
- **Media is referenced-only by default.** The exporter can exclude media; the manifest then
  records each media entry with `path: null` so the archive documents what is missing.
- **No secrets or derived data.** `users`, `api_tokens`, `automation_tokens` and events,
  `library_meta`, `media_meta`, derived search/browser/retrieval tables and machine-local
  `backup_settings` are never written. The archive carries no email, display name or
  `library_id`.
- **Import modes mirror Library JSON.** `restore` requires an empty library and preserves
  scheduling, history and internal IDs; `merge` imports content only with fresh cards and
  ignores scheduling, history, presets, settings and auxiliary sections; `auto` restores an
  empty library and merges otherwise. Merge dedupes media by SHA-256, remaps colliding UUIDs
  and recomputes note content hashes.
- **Media descriptions become part of the media contract.** The companion media schema moves
  from 5 to 6 with a nullable `description` column, editable in the Media Library and carried
  by `.fsz`. The main library schema and Alembic head do not change.
- **Safety is enforced before writing.** The importer validates the manifest, section
  allowlist, sizes, checksums, duplicate IDs, paths and media before the restore transaction.
  Restore is one main-library transaction; media commits separately, so a failed restore can
  leave unused media that the existing purge removes. Cancellation is observed while reading
  and preparing media, not after the restore transaction starts.
- **The API streams the archive into a user-picked file**, with progress and cancel through
  the same registry and progress bar as the specialized `.fszc` import.

## Consequences

- A `.fsz` is the portable, full-fidelity transfer format. Moving to another install no longer
  depends on the desktop backup folder, and a fresh copy can be handed to another person
  without review history or scheduling state.
- The archive layout is a public contract: a new user-owned table or column must update the
  section registry, the manifest validation and the round-trip tests.
- Media descriptions are a companion-schema migration; older app versions cannot open a
  schema-6 companion and must be upgraded first.
- `.fsz` exports are unencrypted and may contain private study content. Help and the UI must
  state that the file is readable by anyone who receives it and is not a backup substitute.
- Hosted PostgreSQL keeps `pg_dump`/`pg_restore` as its operator backup path; `.fsz` works
  through the storage abstraction but is not a database snapshot.
- `.apkg`/`.colpkg` remain out of scope (ADR 0011).
