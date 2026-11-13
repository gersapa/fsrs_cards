---
title: "0118 — Desktop local profiles as separate libraries"
summary: "The desktop app had exactly one local profile: one library.sqlite pair, one backup set, and one browser-storage namespace. Different people sharing one Windows…"
status: "Accepted"
date: "2026-11-11"
---

# 0118 — Desktop local profiles as separate libraries

- **Status:** Accepted
- **Date:** 2026-11-11

## Context

The desktop app had exactly one local profile: one `library.sqlite` pair, one backup
set, and one browser-storage namespace. Different people sharing one Windows account
could not keep their cards, statistics, settings, or backups apart. Hosted mode already
isolates accounts with email/password login; that model does not fit a local-first app
with no server.

ADR 0002 deliberately kept every row `user_id`-scoped so the schema could become
multi-user. That remains true, but it does not answer how one machine can hold more than
one independent local learner.

## Decision

- **A profile is a complete library pair**, not a row in one shared library: its own
  `library.sqlite`, `library.media.sqlite`, blob root, assistant index, `backups/`
  folder, settings, and password hash. Nothing is shared between profiles at the data
  level.
- **The app-level registry lives outside every library** at
  `%LOCALAPPDATA%\app.fsrscards.workbench\profiles.json`. It stores profile UUIDs,
  display names, lock hints, creation/last-used timestamps, and the active profile.
  Paths are derived from the UUID under `profiles/<id>/`; no user-editable path is
  stored. Registry writes are atomic with a `.bak` copy; corrupt registries are
  quarantined and rebuilt from profile folders rather than deleting data.
- **One active profile per running app.** A switch stops the sidecar, persists the new
  active profile, launches the sidecar with that profile's `LIBRARY_PATH`, and reloads
  the workbench. The previous implementation's single local `users` row remains true
  *per library*.
- **Existing data migrates once to a profile named `Default`.** The old `library/`
  folder is renamed into `profiles/<id>/`, the embedding model moves to a shared
  `models/` folder, and the registry is written last. A pre-move `pre-migration`
  snapshot, a migration marker, and orphan-folder recovery make a crash recoverable.
  The move is one-way; rolling back to an older build requires restoring a backup to
  the old path.
- **Profile actions live in the Home sidebar's Profiles… window, the command palette, and
  Settings → Profile**, not a new File menu. The floating manager supports switch, create,
  rename, password management, delete, and removing a missing folder from the list;
  switching warns and requires confirmation, an active review is paused first, and unsaved
  editor drafts are called out. Unprotected inactive profiles are renamed through the
  desktop admin CLI; a protected inactive profile must be opened and unlocked first.
- **The optional password is a local lock, not a hosted account.** It reuses the Argon2
  helpers and `users.password_hash`. Local passwords require at least 8 characters
  (hosted registration keeps 12). The backend holds a process-level unlocked flag;
  business endpoints return `423 profile_locked` until `POST /v1/profiles/unlock`
  succeeds. Flow A applies: every app start and every switch restart locks a protected
  profile before the workbench loads. No unlock secret is stored in browser storage.
- **Password-gated lifecycle.** Delete, rename, change password, and remove password
  require the current password when one is set. Deletion prepares a self-contained
  portable archive outside the profile folder, writes a short-lived authorization file,
  then removes the folder. The last profile cannot be deleted normally.
- **Forgotten-password escape.** The lock screen offers **Erase this profile** after the
  user types its name. It deletes the folder without a backup; backups in an external or
  shared folder are the only recovery. It is documented that anyone at the machine can
  erase a protected profile this way.
- **Browser storage is scoped per profile.** Profile-level preferences are prefixed with
  the local `user_id`; device-level appearance/layout remains shared. The first migrated
  `Default` profile receives the old unscoped values once; a new profile never inherits
  another person's assistant keys, conversations, or saved searches. Hosted/browser mode
  remains unscoped and unchanged.
- **Hosted mode is untouched.** The profile router is mounted only in local mode, and
  the browser platform reports profile management unavailable.
- **No schema migration.** The main schema remains version 39; the companion media
  schema is unchanged. Profiles are a layout and process concern, not new tables.

## Consequences

- Cross-profile restore is refused by `library_meta.library_id`; a backup whose identity
  cannot be proven is not accepted. Copying a profile folder is unsupported because it
  duplicates the library identity.
- Backups, media, and settings are per profile by construction. A shared backup folder
  remains safe because listings and pruning filter by the active `library_id`.
- A profile password prevents casual access through the app but does **not** encrypt the
  library files or backups. Anyone with filesystem access can read them. Encryption at
  rest, recovery keys, and profile duplication are future work.
- The first launch after upgrading moves the library. Users must keep a backup if they
  intend to downgrade to a build that predates this ADR.
- Playwright local-mode flows run in browser mode, where profile controls are hidden;
  switching, migration, and folder deletion are covered by Rust tests and a packaged
  desktop drill rather than the browser E2E suite.
