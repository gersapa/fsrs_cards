---
title: "0063 — Browser card drag updates for flags, decks, and tags"
summary: "The Browser can already select many card rows and act on them with the action bar (suspend, bury, flag, delete), but organizing a selection still means using…"
status: "Accepted"
date: "2026-11-04"
---

# 0063 — Browser card drag updates for flags, decks, and tags

- **Status:** Accepted; amended by ADR 0065 (confirmation, undo, and redo).
- **Date:** 2026-11-04
- **Related:** ADR 0036 (card browser), ADR 0043 (flag palette), ADR 0053 (content
  hashing), `docs/architecture/workbench.md`, `docs/help/browse.md`.

## Context

The Browser can already select many card rows and act on them with the action bar
(suspend, bury, flag, delete), but organizing a selection still means using the flag
picker or opening the embedded editor note by note. Anki's browser supports the direct
gesture the learner asked for: drag selected rows onto a sidebar filter. ADR 0036 listed
Change Deck and Add/Remove Tags as follow-ups whose backend commands did not exist.

The data model decides what a drop can mean. **Flags are per card** (`card_flags`,
integer 0–7, 0 clears). **Deck membership and tags are per note** (`notes.deck_id`,
`tags`/`note_tags`), so a drop affects every card of the selected notes.

The existing bulk actions loop single-resource endpoints. A drop can select a whole
100-row page, so the drag commands use one request and one content unit of work each,
validated before any write.

## Decision

### Gesture

- Every Browser table row is draggable. If the pressed row is part of the current
  selection, the whole visible selection is dragged; otherwise only that row is
  (Anki-style). Selection is not mutated inside `dragstart`.
- The payload travels under the custom MIME `application/x-fsrs-browse-cards` as
  `{cardIds, noteIds}`. It never uses `text/plain`, which the sidebar section reorder and
  the deck tree already read.
- Drop targets are **Flags** rows (all six colors plus **No flag**, which clears), every
  **Decks** tree row (that exact deck, not its subtree), and every **Tags** tree row
  (that exact tag path). A tag-tree parent that exists only because a child tag uses
  `Parent::Child` is not a real tag and is not a target, so a drop cannot create a
  phantom parent tag.
- **Today**, **Card State**, **Note Types**, **Saved Searches**, section title bars, and
  the rest of the panel are not targets: they get no handlers and no hover affordance.
- A valid hovered target uses the accent-soft surface and an accent ring; `dragend`,
  `drop`, and window blur clear the state. A drop is ignored while a bulk action is in
  flight.

### Bulk commands

Three content endpoints, each one `UnitOfWork` and one commit, all-or-nothing (an
unknown or foreign id is a 404 and nothing is written; empty lists are 422):

| Endpoint | Body | Response |
|---|---|---|
| `POST /v1/cards/bulk/flag` | `{card_ids, flag}` (1–500, flag 0–7) | `{cards}` |
| `POST /v1/notes/bulk/deck` | `{note_ids, deck_id}` (1–500) | `{notes}` |
| `POST /v1/notes/bulk/tags` | `{note_ids, tags}` (1–500, 1–32 tags) | `{notes}` |

- **Flag:** every id must resolve to an active card definition owned by the user; the
  flag is set on each card. Duplicate selection ids are collapsed. Flags never affect
  scheduling.
- **Deck:** every note is moved to the named deck. Each existing card's `preset_id`
  follows the target deck's preset, exactly as the note editor's deck change does. The
  move does not regenerate, create, or soft-delete cards; the note's `content_hash` and
  `revision` and every FSRS field stay untouched.
- **Tags:** add-only union. Requested tags are normalized (trim, lower-case, deduped);
  notes that already carry every requested tag are skipped; otherwise the union is saved,
  `content_hash` is recomputed, `revision` advances only when the hash changed, and
  `updated_at` moves. This follows `update_note`, deliberately unlike the reserved
  `marked`/`leech` direct writes, which do not refresh the hash.

The response count is cards for the flag command and **notes actually changed** for the
deck and tag commands (0 when every note was already in the deck / already tagged).

### UI

After a successful drop the panel shows the usual inline `message`, emits
`cards.changed`, clears the selection, and reloads the page and filter lists. Errors use
the existing inline error and reload once so a stale row can be cleared. There is no undo
and no keyboard equivalent in this slice; the selection bar's Flag… picker remains the
keyboard-accessible flag path, and deck/tag assignment remains drag-only.

## Consequences

- One gesture is one atomic request instead of up to 100 round trips, and the sidebar,
  counts, row accents, deck paths, and tags refresh through the existing reload path.
- A drop on a deck or tag intentionally affects every card of the selected notes; the
  message reports notes rather than cards for those commands.
- Dragging a tag onto a synthetic `Parent::` row does nothing rather than creating a tag
  no note carries. Dropping on a real parent tag adds that exact tag, not a descendant.
- No schema or migration change (schema 24). The OpenAPI snapshot and generated client
  gain the three commands.
