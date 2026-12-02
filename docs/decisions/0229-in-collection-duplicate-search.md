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
4. **The keeper defaults to the most-reviewed note.** Each returned note carries `reps`
   (review logs across its active cards), the last six ratings oldest-to-newest, and the
   last grade's study day. The default keeper has the highest `reps`; a tie keeps the
   oldest, the importer's ambiguous-match rule. The keeper always survives the member cap.
   A single keeper radio per group is the only selection control: the user may move the
   keeper, and every non-keeper is the deletion set. There are no per-row checkboxes or
   group/overall select-all controls. A **Most studied** badge marks a strict winner only.
5. **Resolution reuses soft delete.** The dialog hands every non-keeper to Browse's
   existing **Move to Recycle Bin?** confirmation, which runs the existing per-note delete
   path. There is no bulk endpoint, no merge of fields or scheduling state, no automatic
   deletion, and no background scan after imports.
6. **The pure grouping rules live in `modules/content/duplicates.py`** and are unit tested;
   the service reads `NoteRepository.list_import_candidates` (active notes of the type),
   then enriches the returned members with `BrowserRepository.note_study_summaries`, a
   window read over `review_logs` joined to active `card_definitions`. No schema or
   migration changes.

## Consequences

- The Browser gains one read endpoint and one modal. OpenAPI and the generated client
  change; the API contract snapshot test is regenerated.
- A large field (for example `source`) groups the whole note type. The dialog warns that
  the chosen field should normally be unique; the caps keep the response bounded.
- Deleting a duplicate discards that note's review history for the graph. The default
  keeper is the most-reviewed copy, but the user can move it before confirming.
- A tie or an all-zero group keeps the oldest and shows no **Most studied** badge.
- The row's review aggregates cover only active cards; logs of a soft-deleted binding do
  not count. The dialog's keeper and deletion counts cover the returned members, so a
  capped group is decided from its first members.
- An automatic post-import duplicate pass remains out of scope; this ADR does not add one.

## Alternatives considered

- **Content hash only:** already computed at import and would miss duplicates that differ
  in tags or source; it is also not a user-chosen identity.
- **UWorld qbank key only:** `qbank_id` + `year` + `question_id` would fix one import path
  but not hand-added notes or other types.
- **Automatic deletion or merge:** both are destructive or reconcile scheduling state;
  the existing Recycle Bin confirmation is reversible and needs no new write path.
