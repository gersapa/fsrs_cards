---
title: "0053 — Note identity, revisions, and canonical content hashing"
summary: "AI-assisted curation without full-collection access. A user wants to hand an AI one or a few records, let it review or enrich them, and re-import them. The app…"
status: "Accepted"
date: "2026-11-03"
---

# 0053 — Note identity, revisions, and canonical content hashing

- **Status:** Accepted
- **Date:** 2026-11-03
- **Amended:** 2026-11-19 — a supplied GUID that already exists under a definition-compatible note type updates that note under its own type instead of failing as a cross-type conflict; the note type never changes, and incompatible types remain a conflict (ADRs 0156 and 0157 merge behavior).
- **Amended:** 2026-11-19 — GUID identity now also covers UWorld containers and import report note IDs; see ADR 0157.
- **Amends:** ADR 0052 (import identity: the GUID and version rules).
- **Related:** `docs/architecture/synchronization.md` (the future master/student sync design).

## Context

The importer introduced a stable `notes.guid`, but it generated `uuid4().hex` and had no notion of
a content version. Two workflows need more:

1. **AI-assisted curation without full-collection access.** A user wants to hand an AI one or a few
   records, let it review or enrich them, and re-import them. The app must decide whether the
   returned record is identical, an update, or based on a stale copy, using only the record's
   identity and content.
2. **A future master → student distribution model.** A curated master collection would publish
   authoritative content; students would keep their own scheduling, notes, and overrides. The
   master must be able to revise a record without overwriting student-owned state, and clients must
   synchronize incrementally.

The reviewed design brief (flashcard identity, ownership, versioning, synchronization) establishes
the right principles: permanent identity, master-owned content revisions, a content hash for
integrity, strict field ownership, and a change-log sync protocol. This ADR records the parts
implemented now and the parts deferred; the full design lives in
`docs/architecture/synchronization.md`.

## Decision

### Identity

- Notes created by the application receive a **UUID v7** (RFC 9562) in canonical text form. UUID v7
  is time-ordered at millisecond precision; the generator keeps a 12-bit counter so values created
  in the same millisecond remain ordered.
- A user- or import-supplied GUID is honored as-is. GUIDs are **permanent**; existing GUIDs are not
  rewritten to v7. This includes legacy `uuid4().hex` values and explicit identifiers such as
  `pharm-001` in the sample files.
- `notes.guid` remains a string (max 64 characters) unique per user so Anki-style and user-defined
  identifiers remain possible. New application-created notes use the 36-character UUID v7 form.

### Master revision and content hash

- `notes.revision` is an integer starting at 1. It increments **only when the canonical content
  hash changes**. Deck moves, priority, retention, flags, suspensions, card state, and review
  history never increment it.
- `notes.content_hash` is a lowercase SHA-256 hex digest of a canonical, versioned serialization:
  - `hash_schema_version` = 1;
  - the note type key;
  - every field, sorted by field name, with values normalized to Unicode NFC;
  - tags normalized to `trim().lower()` after NFC, deduplicated, and sorted.
- Excluded by construction: deck, priority, retention, card definitions, FSRS state, review logs,
  and presentation data. The hash therefore answers "is this the same master content?" rather than
  "is this the same row?".
- The hash is recomputed by the application after every note create/update. A supplied hash is
  never trusted as the stored value.

### Import version decisions

- The importer matches a supplied GUID as before. It compares the recomputed canonical hash of the
  merged content with the stored hash to decide **unchanged** vs **updated**; the stored hash is the
  authority.
- Notes JSON may carry `revision` and `content_hash` per note. `revision` is the **base revision**
  the editor started from:
  - A lower base revision with different content is a row error (`stale_revision`): the record was
    revised after the copy was taken, so the user must re-export it.
  - A higher base revision is ignored with a warning; the application remains authoritative.
  - The application increments the stored revision; an import never sets it.
- Library JSON carries `revision` and `content_hash` on notes. Restore recomputes the hash for the
  target note type and preserves the payload revision; merge applies the same base-revision rules.
- The CSV export now includes `note_guid`, `revision`, and `content_hash` so a row can be handed to
  an editor and returned with its identity and version intact. The existing CSV importer maps
  `note_guid` as the GUID column; the other two are informational and not field-mapped.

### Ownership today

| Data | Owner | Notes |
|---|---|---|
| Note fields, tags | Master (the local profile) | Included in the hash and revision |
| Note type, templates, presets | Library schema/content | Not part of a note's hash |
| Deck membership | Relationship | Moving a note does not change revision |
| Card priority, retention override | Student/app state | Not in the hash |
| FSRS state, due dates, review logs | Student state | Not in the hash |
| Personal notes, personal tags, field overrides | Future student-owned data | Tables do not exist yet |

There is still one local profile. The separation above is a data-contract separation, not yet a
multi-user master/student split.

### Deferred to future synchronization

The following are deliberately **not** implemented here: a persistent global change log, sync
checkpoints, a sync endpoint/protocol, tombstones beyond the existing soft-delete columns,
student-owned override tables, master/student accounts, and per-record access enforcement. The
identity, revision, and hash columns are the foundation those features need. The design, protocol
sketch, and open questions are in `docs/architecture/synchronization.md`.

## Consequences

- Schema version **21** (`0021_note_content_hash`) adds `content_hash` and `revision`, backfills
  every existing note, and sets revision 1.
- New notes use UUID v7; existing identifiers remain valid and permanent. A client that assumed
  32-character hex GUIDs should accept the canonical 36-character form.
- The import report distinguishes unchanged/updated using the canonical hash, and Notes JSON can
  report stale edits.
- The CSV export shape grows by `note_guid`, `revision`, and `content_hash`; the export remains one
  row per card.
- Future sync can compare revisions and hashes without scanning content, while the change log (when
  added) remains the primary mechanism for deciding what to transmit.
