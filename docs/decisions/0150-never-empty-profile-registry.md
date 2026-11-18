---
title: "0150 — Never-empty profile registry"
summary: "Allow deleting the last desktop profile by replacing it with a new empty Default, and keep the registry as profiles.json rather than moving it to SQLite."
status: "Accepted"
date: "2026-11-17"
---

# 0150 — Never-empty profile registry

- **Status:** Accepted
- **Date:** 2026-11-17
- **Related:** ADR 0118 (desktop local profiles; its last-profile prohibition is
  superseded here), ADR 0138 (workstream ownership).

## Context

ADR 0118 made each desktop profile a complete library and required at least one profile
to remain. The prohibition was enforced in the Rust delete path and mirrored in Settings,
but `erase_profile` (forgotten password) and `forget_profile` (missing folder) could still
empty the registry, leaving the picker at "Create a profile to continue." The user could
not recover without creating a profile first, and the rules were inconsistent between
surfaces.

Anki treats an empty profile list by creating a default profile on the next start; it does
not have a separate "last profile cannot be deleted" rule. Its profile registry lives in
`prefs.db` because SQLite is already Anki's core collection engine and its preferences
include richer per-profile state. Our shell deliberately does not open a library, and the
registry must be readable before the Python backend starts.

## Decision

- **Keep `profiles.json` v1.** It is a tiny, single-writer index with atomic write, a
  `.bak` copy, quarantine, and rebuild-from-folders recovery. Revisit SQLite only if the
  registry gains concurrent writers, becomes a broader shell settings store, or needs
  multi-entity transactions. Even then, backend-owned storage is the first alternative to
  adding SQLite to the shell.
- **Never leave the registry empty.** A shared Rust transition removes the entry and, when
  no profiles remain, inserts a new `Default` entry with a fresh UUID, `legacy_default:
  false`, and no password, and makes it active. The replacement folder is created before
  the old folder is removed; the registry is saved once with a single retry.
- **Apply the invariant to delete, erase, and forget.** Delete keeps its final portable
  archive and authorization token. Erase keeps its typed-name confirmation and remains
  archive-free. Forget remains limited to profiles whose folder is already missing.
- **Start the replacement.** When the removed profile was active or a replacement was
  created, the shell starts the new profile's backend. The renderer reloads after an
  active delete/erase, and the full-screen picker reloads after deleting or forgetting the
  last profile.
- **Keep switching unchanged.** A switch still stops the sidecar, saves the active
  profile, launches the sidecar against the new library, and reloads the WebView. Copy
  now says "restarts the library backend and reloads the workbench" rather than
  "restarts the app".
- **Do not change passwords or backups.** The optional profile password, lock screen, and
  tiered automatic backups keep their current behavior.

## Consequences

- Any successful delete, erase, or forget leaves at least one profile and an active
  profile whose folder exists. The picker no longer dead-ends.
- The replacement `Default` is a new library with a new `library_id`. The removed
  profile's final archive is retained, but the existing foreign-library restore guard
  refuses it in the new profile. Recovery from that archive needs a future explicit
  "adopt foreign backup" flow; this is documented rather than silently promised.
- Profile-scoped browser preferences are not inherited by the new `Default` because it has
  a new local `user_id`. Device-level layout and theme survive.
- If folder removal succeeds but saving the registry fails, the old entry remains on disk
  while its folder is gone; the pre-existing startup "folder missing" recovery applies.
  The save is retried once. A failed archive or failed folder removal changes nothing.
- No schema, migration, OpenAPI, or backend API change. Historical ADR 0118 remains the
  record of the original profile model; this ADR amends only its last-profile rule.

## Alternatives considered

- **Keep blocking the last delete.** Rejected: erase and forget already bypassed the rule,
  and the block forced an unnecessary create-then-delete dance.
- **Require delete + create manually.** Rejected: it leaves the app unusable between the
  two steps and differs across the three removal paths.
- **Move the registry to SQLite now.** Deferred: no concurrency or transactional need
  exists, and it would add a second database engine to the shell.
- **Let the backend own the registry.** Deferred: the picker needs the list before the
  backend starts, so this would add a process spawn to every profile operation.
