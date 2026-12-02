---
title: "0229 — Find Duplicates in the Browser"
summary: "A read-only note-type + field duplicate scan, normalized like import identity, with the oldest note kept and the rest sent through the existing Recycle Bin flow."
status: "Accepted"
date: "2026-12-02"
---

# 0229 — Find Duplicates in the Browser

- **Status:** Accepted
- **Date:** 2026-12-02
- **Related:** ADR 0078 (Browse menu bar), ADR 0052 (import identity), ADR 0053 (content
  hashing), ADR 0157 (UWorld `.fszc`), ADR 0036 (card browser)

## Context

Duplicates can enter the collection without being detected:

- `POST /v1/notes` always inserts;
- CSV/JSON imports match by GUID, or by the note type's first field when a file has no
  GUID, so a changed first field creates a new note;
- `.fszc` import uses GUID only, so the same `qbank_id` + `year` + `question_id` with a
  different GUID becomes a second note.

ADR 0078 left **Notes → Find Duplicates** disabled because no duplicate-search endpoint
existed. The user asked for an on-demand deduplicator over notes already in the collection.
This ADR records the contract; it supersedes that one gap without changing ADR 0078's
other decisions.

## Decision

1. **Scope is one note type and one field.** The Browser's Find Duplicates dialog asks for
   a note type (seeded from the focused row) and a field (default: the first field by
   ordinal). A scan compares that single field; there is no multi-field key and no
   cross-type grouping.
2. **Normalization matches GUID-less import identity:** Unicode NFC, whitespace runs
   collapsed, leading/trailing whitespace trimmed, casefold. HTML is compared as stored;
   v1 does not strip markup or fold accents. Empty values are skipped, not grouped.
3. **Read-only endpoint:** `GET /v1/browser/duplicates` with `note_type_id`, `field`,
   `limit` (groups, default 50, max 500) and `member_limit` (notes per group, default 10,
   max 100). It is user-scoped, excludes soft-deleted notes, and includes suspended notes.
   Groups and members are capped; the response reports true `group_count`,
   `duplicate_note_count`, and `scanned` totals and sets `truncated` when a cap drops data.
4. **The keeper is the oldest note** (`created_at`, then `note_id`), the same rule the
   importer uses for an ambiguous first-field match. The keeper is the first member and
   always survives the member cap. The UI may move the keeper within a group.
5. **Resolution reuses soft delete.** The dialog checks every non-keeper by default and
   hands the selected note ids to Browse's existing **Move to Recycle Bin?** confirmation,
   which runs the existing per-note delete path. There is no bulk endpoint, no merge of
   fields or scheduling state, no automatic deletion, and no background scan after imports.
6. **The pure grouping rules live in `modules/content/duplicates.py`** and are unit tested;
   the service reads `NoteRepository.list_import_candidates` (active notes of the type) and
   maps its candidates into the pure model. No schema or migration changes.

## Consequences

- The Browser gains one read endpoint and one modal. OpenAPI and the generated client
  change; the API contract snapshot test is regenerated.
- A large field (for example `source`) groups the whole note type. The dialog warns that
  the chosen field should normally be unique; the caps keep the response bounded.
- Deleting a duplicate discards that note's review history for the graph. The keeper is
  the default, but the user can move it before confirming.
- An automatic post-import duplicate pass remains out of scope; this ADR does not add one.

## Alternatives considered

- **Content hash only:** already computed at import and would miss duplicates that differ
  in tags or source; it is also not a user-chosen identity.
- **UWorld qbank key only:** `qbank_id` + `year` + `question_id` would fix one import path
  but not hand-added notes or other types.
- **Automatic deletion or merge:** both are destructive or reconcile scheduling state;
  the existing Recycle Bin confirmation is reversible and needs no new write path.
