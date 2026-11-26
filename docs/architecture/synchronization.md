---
title: "Note identity and future synchronization"
summary: "This document describes the identity/versioning foundation implemented in schema 21 and the master → student synchronization model the application is prepared…"
status: "Active"
date: "2026-11-13"
---

# Note identity and future synchronization

This document describes the identity/versioning foundation implemented in schema 21 and the
master → student synchronization model the application is prepared for. The foundation is real
today; the synchronization protocol itself is **future work**.

See ADR 0053 for the decision and ADR 0052 for the import conventions.

## 1. Why this model

The reviewed design brief proposes a master-authoritative model: a curator owns authoritative
content, students receive copies, and synchronization updates only master-owned content while
preserving student-owned learning state. That is the right fit for curated decks and for the
immediate AI-assisted editing workflow.

The principles retained from the brief:

- **Identity is permanent.** A record keeps one identifier for its whole life, including renames,
  moves, and revisions.
- **Master content is versioned.** A revision number and a canonical content hash let the
  application decide whether a returned record is identical, newer, or based on a stale copy.
- **Ownership is explicit.** Content fields belong to the master; scheduling and personal data
  belong to the student.
- **Sync is incremental and idempotent.** A change log and a client checkpoint drive what is sent;
  the content hash verifies integrity, not identity.
- **Deletion is a tombstone.** Soft deletion already preserves review logs and personal data.

The brief's caveats are also retained: hashing is for integrity/idempotence, not the primary
change detector; the canonical format must be versioned with an allowlist; ownership must be
enforced at the data layer when a real master/student split exists.

## 2. Ownership map

| Data | Owner today | Future |
|---|---|---|
| Note fields (`front`, `back`, choices, `correct`, cloze text) | Master | Master; student may override a field |
| Note tags | Master (single tag set) | Split into master tags and personal tags |
| Note type and templates | Library schema | Master schema, versioned separately |
| Deck membership and ordering | Relationship | Master subscription/deck assignment; moves do not change identity |
| Card importance, retention override | Student/app state | Student |
| FSRS state, due dates, flags, suspensions, burials | Student state | Student |
| Review logs | Student state (append-only) | Student |
| Personal notes, highlights, personal tags, field overrides | Not implemented | Student-owned tables keyed by note GUID |

Today the local profile is both master and student. The table defines the contract that a future
split will enforce; it does not yet create separate accounts.

## 3. Identity and versioning (implemented)

Every note has:

| Column | Meaning |
|---|---|
| `guid` | Permanent, user-unique identity. Application-created notes use UUID v7; legacy and user-supplied identifiers are preserved. |
| `revision` | Master content revision, starting at 1 and incremented when `content_hash` changes. |
| `content_hash` | SHA-256 of the canonical master content. |
| `created_at` / `updated_at` | Timestamps; `updated_at` moves on any repository update, including scheduling-only edits. |
| `deleted_at` | Soft-delete tombstone (already present). |

`uuid7()` in `modules/content/identifiers.py` is monotonic within a millisecond (12-bit counter) and
thread-safe. UUID v7 is time-ordered, but synchronization ordering must still come from the change
log described below.

### When the revision changes

- Note fields change → hash changes → revision +1.
- Note tags change → hash changes → revision +1.
- Note type changes → the note type key is in the hash → revision +1.
- Deck move, importance, retention, flags, suspension, burial, or review submission → hash unchanged
  → revision unchanged.
- A no-op update (same fields, same tags) → hash unchanged → revision unchanged.

## 4. Canonical content hash (implemented)

`note_content_hash(note_type_key, fields, tags)` in `modules/content/hashing.py` serializes:

```json
{
  "hash_schema_version": 1,
  "note_type": "basic",
  "fields": [["back", "…"], ["front", "…"]],
  "tags": ["cardio", "pharm"]
}
```

as UTF-8 JSON with no insignificant whitespace, then returns the lowercase SHA-256 hex digest.

Rules:

- Fields are sorted by name, so reordering a note type's fields does not change a note's hash.
- Values are normalized to Unicode NFC; whitespace and case inside values are preserved.
- Tags are normalized to NFC `trim().lower()`, deduplicated, and sorted.
- The note type key is included so a type change is a content revision.
- Deck, importance, retention, card definitions, FSRS state, and review logs are excluded.
- A `media:<uuid>` reference is ordinary field text, so it participates in the canonical
  hash. Media bytes are library-local and are not hashed; a future synchronization channel
  must transfer the companion store separately and map library-local media IDs.
- `hash_schema_version` is part of the payload. A future canonical change must bump it and define a
  migration/compatibility rule.
- Legacy option-row Multiple Choice (pre-ADR-0046 custom types) stores its choices in
  `note_options`, not in fields, so those options are outside the note hash. Use the field-based
  Multiple Choice type for sync-ready content; the importer still compares legacy options when it
  receives them so an option-only edit is applied.

## 5. Implemented vs future

| Capability | Status |
|---|---|
| Permanent GUID, UUID v7 for new notes | Implemented (schema 21) |
| `revision` and canonical SHA-256 `content_hash` | Implemented (schema 21) |
| Revision increments only on master content changes | Implemented |
| Import decides unchanged/updated by canonical hash | Implemented |
| Notes JSON base `revision` with stale-edit error | Removed (ADR 0154) |
| Notes table carries `note_guid`, tags, importance, retention (no revision/hash) | Implemented (ADR 0156) |
| Library JSON carries `revision`/`content_hash` | Implemented |
| Soft-delete tombstones | Implemented (existing `deleted_at`) |
| Library JSON v2 export plus notes/cards table export | Implemented (ADRs 0054, 0153, and 0156) |
| Scoped note/search/deck/subtree/collection export | Implemented (ADR 0055) |
| Single-record export for AI editing | Implemented (note scope; ADR 0055) |
| Scoped, authenticated record token for an external editor | Future |
| Persistent global change log and sync checkpoint | Future |
| Sync endpoint/protocol, retry/idempotency | Future |
| Master/student accounts and per-record access enforcement | Future |
| Student personal tags, notes, highlights, field overrides | Future |
| Tombstone retention policy and student-data archive rules | Future |
| Multiple masters, selective deck subscriptions, auditing | Future |

## 6. The AI single-record workflow (available direction)

The immediate use case is a curated edit of a few records without exposing the collection:

1. Export one record as **scoped Library JSON** with its `guid`, `revision`, `content_hash`,
   note type, fields, and tags. The export must not include unrelated records. Use the note
   scope (one or more GUIDs or note IDs), a Browser search/selection, or a deck scope
   (ADR 0055).
2. An AI or person edits the fields and returns the record in the same Library JSON form,
   ideally keeping the original `revision` as the base.
3. The application matches by `guid`, recomputes the canonical hash, and:
   - identical hash → unchanged, no write;
   - different hash and the base revision equals the stored revision → update, revision +1;
   - different hash and the base revision is older → `stale_revision`; ask the editor to re-export;
   - no matching GUID → a new record (revision 1).
4. Student-owned state (scheduling, review history, importance, retention) is never touched.

The identifier and hash foundation and the scoped export are implemented (ADR 0055): a user can
export a single note, a filtered set, a deck/subtree, or the collection through the scoped
Library JSON path. The notes table carries the GUID but not `revision`/`content_hash`, so it is
not the AI editing carrier; the cards table carries neither. A scoped, authenticated way to hand
one record to an external editor — a short-lived, record-scoped token that cannot read the rest
of the library — remains future security work; until then the user exports the exact scope
themselves.

Security notes for that workflow: give the editor only the selected record, not a full-library
token; prefer a read-only export followed by a separate import; treat returned content as untrusted
input and validate it through the same import rules.

## 7. Future master/student synchronization

### 7.1 Master-side model

- A master owns authoritative note content: `guid`, `revision`, `content_hash`, fields, master tags.
- Every master write increments the revision when content changes and, atomically, appends a
  **change-log entry**:
  - one monotonically increasing `change_sequence` per master;
  - the note GUID;
  - the operation (`upsert` or `delete`);
  - the revision and content hash for upserts;
  - a timestamp.
- Deletions write a tombstone. The record's identity is never reused.
- Deck membership, subscriptions, and other relationships are modeled separately from the note, so
  reorganizing a deck does not change identities or content revisions.

### 7.2 Student-side model

- A student stores the master note content keyed by `guid`, with the master `revision` and
  `content_hash` it last received.
- Student-owned tables keyed by the same GUID hold scheduling, personal notes, tags, highlights,
  and optional field overrides.
- A per-master checkpoint stores the last successfully applied `change_sequence`.

### 7.3 Protocol

1. The student requests changes after its checkpoint.
2. The master returns upserts and tombstones ordered by `change_sequence`, with a page limit and a
   `next_sequence` cursor.
3. The student applies a page transactionally:
   - new GUID → insert master content and create local scheduling state;
   - existing GUID with a newer revision → replace master-owned fields only, preserve student data
     and overrides;
   - existing GUID with the same revision/hash → no-op;
   - tombstone → mark the master content deleted but keep student data per the retention policy.
4. The checkpoint advances only after the whole page commits. Re-applying a page is idempotent.
5. Interrupted transfers resume from the last committed checkpoint. The change log is the authority
   for ordering; revisions/hashes detect corruption and duplicate application, not which records to
   send.

Conflicts: because the master is authoritative, a student never creates master revision conflicts.
Student edits to master fields go through a separate correction-request workflow. Concurrent master
edits are serialized by the master and appear as ordered change-log entries.

### 7.4 Deletion

- A tombstone is retained until all known clients can receive it (or according to a documented
  retention policy).
- Deleting master content must not silently delete review history or personal notes. The product
  must define whether associated student data is archived, retained read-only, or explicitly
  removed.
- Reusing a deleted GUID is forbidden. The local import already assigns a fresh GUID when a
  supplied GUID belongs to a deleted note.

## 8. Scaling considerations

- The change log is append-only and indexed by `change_sequence`; clients fetch pages, not the
  collection.
- The master can compact/archive log entries older than the oldest active checkpoint only with a
  documented policy; otherwise clients that have been offline too long need a full resync.
- Hashes are computed from an allowlisted canonical payload, so they are stable across storage
  schemas (SQLite/PostgreSQL) and do not depend on row ordering or timestamps.
- Sync pages should be transactional and bounded; retries must be idempotent by GUID + revision.

## 9. Open questions

1. Where does the master live for a local-first product: the hosted service, a shared library file,
   or an exported "master deck" bundle? The identity model is independent of that choice, but the
   transport and authentication differ.
2. Tombstone retention: how long after a deletion must a client be able to sync without a full
   reset?
3. Student field overrides: which fields may be overridden, and how is an override presented next to
   a revised master value.
4. Master tags vs personal tags: split the current single tag set or keep personal tags in a
   separate table.
5. Change-log compaction and full-resync protocol.
6. Conflict policy for student-submitted corrections (suggested edits, review queue, attribution).
7. Whether a single record can be exported to an external editor with a short-lived, record-scoped
   token rather than a library-wide token.

## 10. Future test plan

- UUID v7 layout, monotonic generation, and uniqueness under concurrency.
- Hash determinism across field order, tag order/duplication, Unicode normalization, and
  SQLite/PostgreSQL storage.
- Revision increments for field/tag/type changes and no increment for scheduling/deck/importance
  changes.
- Import unchanged/updated/stale-revision decisions.
- Sync new records, revisions, unchanged records, tombstones, duplicate pages, interrupted pages,
  checkpoint recovery, student overrides, and preservation of review history.
- Access control: a student token cannot write master content; a record-scoped export cannot read
  unrelated records.
