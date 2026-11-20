---
title: "Session history"
summary: "Session history lists past and paused review sets, with Resume, Pause, End, Delete, and a Recycle Bin for deleted sets."
status: "Active"
date: "2026-11-20"
---

# Session history

Session history lists the bounded review sets you have started, paused, ended,
or deleted. Ordinary due-stream reviews do not create a session, so they do not
appear here.

Open it from the **Review** activity's sidebar: **Session history**. The panel
has two views:

- **History** — active, paused, and ended sets.
- **Recycle bin** — deleted sets, newest deletion first. Deleted sets keep their
  counts until you restore or permanently delete them.

## Columns

| Column | Meaning |
|---|---|
| Started | When the set began |
| Mode | The set's review mode |
| Scope | The deck, tag, saved search, or selection it covers |
| Status | Active, paused, ended, or deleted |
| Cards | The number of cards in the set |
| Kinds | The mix of new, learning, and review cards |
| Reviewed | How many items were reviewed |
| Skipped | How many were skipped |
| Remaining | How many are still pending |
| Ended / Deleted | When the set closed or moved to the bin |

## Actions

Select one or more rows, then use the toolbar:

- **Resume** — reopen the set in Review.
- **Pause** — keep the set for later without ending it.
- **End…** — close the set permanently.
- **Delete…** — move the set to the Recycle Bin.
- **Restore** (Recycle bin) — return the set to History.
- **Delete permanently…** (Recycle bin) — remove the set for good.
- **Clear** — clear the selection, not the rows.
- **Refresh** — reload the list.

**Pause** keeps a set resumable. **End** closes it; it stays in History but
cannot be resumed. **Delete** moves it to the bin, where it can still be
restored. A manually ended set refuses a later **Undo grade**; a set that a
grade change completed can be reopened by that undo.

The row menu offers the same actions as the toolbar. Use the checkboxes or the
keyboard row selection; the selection count above the table shows how many sets
are selected.

The **?** beside Refresh opens this page.

Related help: [Review](review.md), [Decks](decks.md), [Recycle Bin](recycle-bin.md).
