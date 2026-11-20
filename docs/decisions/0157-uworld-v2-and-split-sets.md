---
title: "0157 — UWorld .fszc v2, app export, standard split sets, and atomic set import"
summary: "Define .fszc v2 with qbank/year identity, an embedded note type, required GUID/question_id, an app exporter, partNN split archives with a set block, and atomic staged set import."
status: "Accepted"
date: "2026-11-19"
---

# 0157 — UWorld .fszc v2, app export, standard split sets, and atomic set import

- **Status:** Accepted
- **Date:** 2026-11-19
- **Implementation:** delivered on branch `transfer-redesign` in slices 5–11; see
  [Import/export redesign](../tasks/slices/2026-11-19-transfer-redesign.md).
- **Amends:** 0125 (`.fszc` specialized container), 0132 (`.fszc` multi-volume sets), 0137
  (`.fszc` source fill), 0147 (record and entry caps), 0148 (progress and cancel), 0151
  (full collection archive), 0155 (deck archive and split sets), 0156 (unified transfer
  surface).
- **Related:** 0048 (Multiple Choice CSV convention), 0053 (note identity), 0105 and 0116
  (media references), 0128 (Multiple Choice fields), 0134 (note type files).

## Context

The `.fszc` UWorld container was import-only, version 1, and identified records by a
`source_id` field with a note-type hint rather than a contained definition. Multi-volume
sets were split with a separate sidecar (`<base>.fszc-set.json`) and imported part by part,
so a caller had to assemble the set and a failure mid-set left earlier parts applied. The
note type travelled as a hint matched by key or name, so a library without a matching type
could not import without manual setup.

The approved redesign needs a self-describing container that carries its note type,
identity that survives re-import, and both import and export in the app. Split containers
need one naming scheme across `.fszc` and `.fszd`, the set table inside the archive rather
than a sidecar, and an import that is all-or-nothing.

This ADR supersedes the v1 container contract and the sidecar split-set policy. It does not
change the media store, section archive layout, or note identity model.

## Decision

### `.fszc` format version 2

- The manifest requires container-level `qbank_id` and `year` (4-digit string or integer,
  normalized to a string). `deck_path` is an optional import hint; import prefills it,
  accepts an existing or new deck, and creates missing paths. `source_id` is forbidden; its
  presence is a record error. Version 1 containers are rejected.
- The full note type is embedded as `note_type.json` (a `.fsznt` document). Import uses it
  by default with safe match-or-copy semantics: reuse an exact matching type, otherwise
  create a suffixed copy; never overwrite a local definition. The user may instead choose an
  existing type.
- Every record requires a normal UUID `guid` and a non-empty `question_id` field. Import
  adds `qbank::<id>` and `year::<year>` tags. GUID is the only identity; there is no
  automatic qbank duplicate matching.
- Shared note options and source fill/replace-source continue to apply.

### App `.fszc` export

- The app exports version 2 from exactly one UWorld/Multiple Choice note type. The container
  carries GUID, `question_id`, fields, tags, priority/retention, the embedded note type,
  qbank/year, the deck hint, and referenced media bytes. `media:<uuid>` references are
  rewritten to `asset:media/<sha>.<ext>` and the referenced bytes are packaged.
- The filename is `<qbank>_<year>_<YYYYMMDD>.fszc`; the save dialog chooses the location.

### Split sets

- Parts are `<base>.part01.<ext>`, `<base>.part02.<ext>`, and so on. Every part manifest has
  a `set` block with `format: "fsrs-cards-split-set"`, `version: 1`, `set_id`,
  `archive_name`, `part`, and `part_count`.
- `part01` carries the full `parts` table (name, size, SHA-256, format counts) and is written
  last. There is no sidecar JSON. The policy applies to `.fszc` and `.fszd`; whole-collection
  `.fsz` splitting remains deferred.
- Desktop selects `part01` and resolves siblings automatically. Browser selects the
  containing folder (directory picker or `webkitdirectory` fallback) and resolves `part01`
  plus parts.
- Set import is **atomic**. All parts are uploaded and staged first, validated (set id,
  part count and names, sizes, SHA-256, format/mode/schema), then imported in one
  transaction. A failed part or cancel applies no set rows. Media staging follows the
  existing archive media semantics; orphaned media from a late failure may remain and is
  reported and cleaned by the normal unused-media path.
- Old sidecar sets and old v1 containers are not supported for new imports.

## Consequences

- A `.fszc` is self-describing: it imports into a library that lacks the UWorld note type.
- GUID and `question_id` are the identity contract; `source_id` disappears.
- One splitter policy covers `.fszc` and `.fszd`, and the set table is verified inside the
  archive rather than in a mutable sidecar.
- The companion WebScrapBook exporter project
  (`Wscrap_Editor/uworld-fsrs-cards-export`) is the external reference builder. A change to
  this container or `.fsznt` contract updates its `index.html`, `CLAUDE.md`, `note_type.json`,
  samples, and `export_fszc.py` validation in the same change.
- Atomic set import needs staged uploads and combined processing; the stager, validation,
  rollback, media deduplication, and cleanup are covered by tests.
- Browser cannot read sibling files, so the folder picker is mandatory there; Tauri resolves
  siblings by path.
- The `set` block is optional, so single `.fszd` archives from 0155 remain readable.
- OpenAPI, generated client, sample scripts, tests, help, architecture, and the slice record
  change with the implementation. No schema or migration change is required.

## Deferred

- Automatic qbank duplicate matching using `qbank_id` + `year` + `question_id`.
- UI-driven split export; splitting remains in `scripts/`.
- Whole-collection `.fsz` splitting.
- Read/migration support for v1 containers and old `.fszc-set.json` sidecars.
- Deck settings inside `.fszc`.
