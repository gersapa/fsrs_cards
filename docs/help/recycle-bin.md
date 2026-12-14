---
title: "Recycle Bin"
summary: "Deleted notes and cards wait in a separate Recycle Bin panel, where they can be restored or permanently erased with their review history."
status: "Active"
date: "2026-11-18"
---

# Recycle Bin

Deleting a note or a card does not remove it immediately. It moves to the Recycle
Bin, a separate activity in the activity bar (the trash icon). The bin lists the
notes you deleted and the individual cards you removed from notes that are still
active.

## What appears in the bin

- **Notes** you deleted. A note entry carries the cards that were deleted with it.
- **Cards** you removed on their own from a note that is still active. The note
  stays in the library; only that card waits in the bin.
- **Documents** you moved from the Documents panel. Documents have no cards or
  review history, so restoring or purging one only affects that document.
- If a note is deleted and you had already removed one of its cards earlier, the
  note and that earlier card are separate entries. Restoring the note does not
  bring back the card you removed earlier.
- Automatic changes — removing a card type, changing a note type, or rewriting
  cloze cards — do not create bin entries. Assistant undo and other system
  changes also stay out.

Deleted notes and cards disappear from Browse, the deck counts, Review, search,
and statistics, but their content and review history remain until you purge them.

## Restore

Select one or more entries and choose **Restore**. Restoring a note brings back
the note and the cards that were deleted with it. Restoring a card brings back
that one card. Tags, options, scheduling state, and review history were never
removed, so everything returns unchanged.

Restore is blocked when the destination no longer exists:

- **Its deck was deleted.** Restore the deck or move the note to another deck
  before restoring it.
- **Its card type was removed.** The card stays in the bin as an un-restorable
  entry. Purging it is still possible.
- **Its note is still in the bin.** Restore the note first; the card returns with
  it.

Cards whose card type was removed when a note was restored reappear as card
entries in the bin, so you can see what remains.

## Delete permanently

**Delete permanently…** erases the selected entries for good. It removes the
note or card, the card bindings, the FSRS card rows, and the entire review
history: review logs, multiple-choice presentations, session items, planned
review rows, schedule changes, flags, suspensions, burials, priorities, and group
memberships. The confirmation states this. There is no undo.

This is the only path that deletes review logs. It can change the review counts
used for daily allowances and statistics, because those records no longer exist.
If a session is open, Review reloads; an affected set reconciles or completes.

**Empty Recycle Bin…** performs the same purge for every entry. There is no
automatic expiry and no background cleanup; items stay until you restore or
delete them.

## Search and filters

The **All**, **Notes**, and **Cards** tabs show the total for each kind. The
search box matches note text and titles. The table shows the title, deck, note or
card type, card count, deletion time, and whether a restore is blocked.

Pressing **Delete** or **Backspace** opens the permanent-delete confirmation.
Ctrl/Cmd+A selects every entry on the page, Shift-click selects a range, and
Ctrl/Cmd-click toggles one entry.
