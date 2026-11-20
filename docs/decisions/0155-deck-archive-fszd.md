---
title: "0155 — Deck archive (.fszd) and split sets"
summary: "Define .fszd as a section archive scoped to a deck/subdeck or note set, with full/fresh modes, active-only content, media, and independent split parts."
status: "Accepted"
date: "2026-11-18"
---

# 0155 — Deck archive (.fszd) and split sets

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amended:** 2026-11-19 — split sets now use partNN naming and an in-archive set block with atomic import; see ADR 0157.
- **Amends:** 0011 (import/export scope), 0055 (scoped export levels), 0125 (`.fszc`
  specialized container), 0132 (`.fszc` split sets), 0151 (full collection archive),
  0153 (Q&A delimited import/export).
- **Related:** 0048 (Multiple Choice CSV convention), 0053 (note identity), 0105 and
  0116 (media references), 0129 (video/audio media), 0138 (workstream ownership).

## Context

The whole-collection `.fsz` archive carries every user-owned section, so moving one deck
meant exporting the entire library. Library JSON can select a deck, but it is a structured
document without media bytes and with a different restore path. Q&A CSV is intentionally
limited to fields and a single note type. Users need a portable, media-inclusive container
for one deck or a deck subtree that restores the same content, scheduling state, and review
history when the whole collection archive is unnecessary.

The specialized `.fszc` UWorld container already established the split policy for files
larger than one container: independent parts, each readable on its own, plus a small set
manifest. The owner asked to keep that policy for deck containers and to defer the same
work for whole-collection `.fsz` files.

## Decision

- **`.fszd` is a scoped `.fsz`, not a new document format.** It uses the same ZIP layout
  (`manifest.json`, `sections/*.json`, `media/<sha256>.<ext>`), the same section registry,
  checksums, caps, and import engine. The manifest adds `kind: "deck" | "notes"` and a
  `scope` object; a `.fsz` without those fields remains a collection archive.
- **Scope.** A deck scope selects the deck subtree or the exact deck, including ancestors
  and empty subdecks in the selected subtree. A notes scope selects an explicit note set.
  Only active notes, cards, and decks travel; the Recycle Bin is a `.fsz` concern. The
  dependency closure follows the Library JSON scope rules: used note types and preferences,
  decks and ancestors, referenced presets and the default preset, tags, cards, logs,
  options, priorities, card actions, and presentations. Groups, weight profiles, sessions,
  revision plans, and assistant batches travel only when every referenced card/note/deck is
  in scope; otherwise they are omitted with a warning because they are library-wide history.
  User-global settings, labels, retention/rating/browser/suggestion preferences, and
  capacity observations are carried so a restore is self-contained.
- **Full and fresh.** `full` keeps scheduling state, due dates, review logs, presentations,
  plans, and assistant proposal history. `fresh` uses the existing fresh section subset:
  notes, note types, decks, tags, new cards, defaults, and media, with no repetition data.
  The archive reports its mode on inspect.
- **Media.** Referenced media bytes, descriptions, and tags are included by default and can
  be excluded. Import deduplicates by SHA-256 and remaps colliding media IDs.
- **Import is auto by default.** **Auto** restores an empty library and merges otherwise;
  **Restore** requires an empty library and keeps identity and history; **Merge** is
  content-only with fresh cards. The same Existing notes, Match scope, and tag options as
  the `.fsz` import apply.
- **Split sets follow the `.fszc` policy.** Each part is a complete `.fszd`, and
  `<base>.fszd-set.json` (`format: "fsrs-cards-archive-set"`, version 1) lists `fsNN.fszd`
  parts with size, SHA-256, note/card/log counts, media counts, and totals. A set imports
  in manifest order: the first part may restore an empty library; later parts merge. Parts
  partition at note boundaries. Shared sections (note types, decks, presets, settings, tags,
  and global preferences) are repeated in each part. Groups, sessions, plans, and assistant
  batches that span parts are omitted from every part with a warning; fully contained rows
  stay. Shared media bytes are repeated where needed and deduplicated on import.
- **Splitting is a script, not an API action.** `scripts/split_fszd.py` validates the
  source, writes parts, verifies each part, and writes the set manifest. The workbench
  imports a set by matching the manifest to the selected parts; it does not call a
  server-side splitter.
- **Whole-collection `.fsz` splitting remains out of scope.** The same policy can be
  applied later, but `.fsz` is not changed in this slice.

## Consequences

- A deck can be moved with its history and media without carrying the rest of the library.
- A `.fszd` is still unencrypted and is not a backup; the SQLite backup and restore flow
  remains the recovery mechanism.
- A deck archive is one note-type set per selected deck subtree; mixed note types are
  supported because the container carries note type definitions, unlike Q&A CSV.
- Importing parts separately is safe because each part is a valid archive; a set manifest
  only supplies ordering and integrity checks.
- The splitter is stdlib-only so it can handle sources larger than the importer's
  per-container limits, and each part remains within the normal import limits.
- Documentation, help, OpenAPI, client, tests, roadmap, and the slice record move with the
  change. No schema or migration change is required.
