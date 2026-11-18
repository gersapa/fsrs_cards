---
title: "0152 — Cards and notes recycle bin with user-initiated history purge"
summary: "Add a separate Recycle Bin for deleted notes and cards, restore by deletion batch, and permit a user-confirmed permanent purge that also erases review history."
status: "Accepted"
date: "2026-11-18"
---

# 0152 — Cards and notes recycle bin with user-initiated history purge

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amends:** 0004 (notes, cards, and note types), 0005 (fsrs-core boundary), 0033
  (template editing), 0034 (note-type conversion), 0081 (session recycle bin),
  0124 (media recycle bin), 0151 (full collection archive).
- **Related:** 0036 (card browser), 0076–0077 (browser projections), 0105 (media),
  0144 (review-log IDs), 0149 (image viewer).

## Context

Notes and card bindings have been soft-deleted since the first content slice:
`notes.deleted_at` and `card_definitions.deleted_at` hide a row without removing
it, so review logs stay append-only. There was no way to see, restore, or clean
up those rows. The only recovery was rebuilding a whole library backup.

Session History and the Media Library already have Recycle Bins (ADRs 0081 and
0124). A note or card deletion needs the same visible lifecycle, but with one
extra requirement: the user must be able to delete content permanently, including
the review history that belongs to it. Keeping orphaned cards and logs forever
would mean "permanent delete" does not mean what it says.

## Decision

### Bin membership and storage

Migration `0047_content_recycle_bin` (schema 45) adds nullable `deleted_reason`
and `deletion_batch_id` columns to `notes` and `card_definitions`, plus
`(user_id, deleted_at)` indexes. The reason vocabulary is:

- `user` — a user deletion; the only reason listed in the bin.
- `template` — a card removed because its template was removed.
- `system` — automatic reconciliation, such as a cloze/field change or a
  note-type conversion.
- `undo` — an assistant undo removed a note.

A user deletion stamps one `deletion_batch_id` on the note and every card deleted
with it. A card removed on its own gets its own batch. Legacy soft-deleted rows
have `NULL` and are intentionally not listed. A note entry and an earlier
individually deleted card can both be listed; restoring the note restores only
its batch, while the earlier card stays in the bin.

`delete_card_definition` now soft-deletes the note when it removes the last active
card, matching `delete_card`; previously it left an invisible empty note.

### Timestamps and retention

The bin stores nothing new about time beyond `deleted_at`. There is no automatic
expiry and no background worker. Items stay until the user restores, permanently
deletes, or empties the bin.

### API and UI

A new `recycle_bin` module serves:

- `GET /v1/recycle-bin` with `kind=all|notes|cards`, text search, and paging.
  Entries carry the note or card-definition id, note/card ids, title, deck path,
  note-type and template names, card count, deletion time, and a blocked reason.
- `POST /v1/recycle-bin/notes/restore` and `/cards/restore`.
- `POST /v1/recycle-bin/notes/purge` and `/cards/purge`.
- `POST /v1/recycle-bin/empty`.

The workbench adds a separate **Recycle Bin** activity and panel. It lists entries
with All/Notes/Cards counts, search, and selection, and offers Restore, Delete
permanently…, and Empty Recycle Bin…. Blocked entries can still be purged. The
Browse delete confirmation becomes an in-panel dialog (“Move to Recycle Bin”) so
native WebView prompts cannot bypass it.

### Restore

Restoring a note clears its deletion fields and restores its batch's definitions
whose template is still active and belongs to the note's current note type.
Cards deleted with the note but whose type was removed stay in the bin and appear
as card entries. Restore is blocked when the note's deck is deleted; a card is
blocked when its note is still deleted, its deck is gone, or its template was
removed. The API reports restored, blocked, and missing ids in one batch.

Saving through the normal repositories rebuilds the browser projection and
search fields, so a restored note is fully searchable again.

### Permanent purge (append-only exception)

Purging is the single deliberate exception to invariant 3. It is user-initiated,
irreversible, and performs one transaction in this FK-safe order:

1. `card_presentation_options`
2. `card_presentations`
3. `review_session_items`
4. `review_logs` (the append-only exception)
5. `revision_planned_reviews`, `card_schedule_changes`, `group_members`,
   `card_priorities`, `card_suspensions`, `card_flags`, `card_burials`
6. `card_definitions`
7. `cards`
8. `note_tags`, `note_options`, `note_search_fields`, `browser_cards`
9. `notes`
10. the note's derived retrieval vectors, after the main commit

Card ids are collected before deletion so the ordering survives the removal of
the definitions. Deletes are chunked. Purging a note removes every definition,
including cards in earlier batches; purging a card leaves the note and its
siblings intact.

Consequences the confirmation states: past daily review counts and daily
allowances, statistics, optimizer input, and session/plan presentation rows lose
the purged records. An open Review pane reloads; reconciliation trims or
completes the set. `revision_plan_adjustments.card_id` and
`assistant_proposal_items.target_note_id` have no foreign key; their historical
rows remain and may reference a missing id.

### Transfer and backups

Library JSON carries `deleted_reason` and `deletion_batch_id` as optional fields.
The v1 compatibility document keeps its existing schema marker; older importers
ignore the extra fields. `.fsz` full mode already carries whole table rows and
now preserves the fields; fresh mode still excludes soft-deleted content. The
archive minimum schema stays at 44 so older archives restore. SQLite backups are
whole-file snapshots and need no change.

## Consequences

- A deleted note or card is recoverable until the user purges it.
- Automatic and system deletions never clutter the bin.
- Permanent deletion truly removes content, cards, and review history; it is the
  only exception to the append-only log rule and must stay confined to this
  user-confirmed path.
- Purging changes historical statistics and allowances. The UI warns before the
  action, and the ADR makes the trade-off explicit.
- Blocked entries (deleted deck or removed card type) remain visible and
  purgeable; there is no deck/template restore surface yet.
- A note whose deck was deleted cannot be restored until the deck exists again.
  This is a known limitation, not a silent failure.
