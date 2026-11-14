---
title: "0065 — Browse drag confirmation, undo, and redo"
summary: "ADR 0063 made a drop apply immediately: a deck drop moves every affected note, a tag drop edits every affected note, and a flag drop changes every card. The…"
status: "Accepted"
date: "2026-11-04"
---

# 0065 — Browse drag confirmation, undo, and redo

- **Status:** Accepted
- **Date:** 2026-11-04
- **Amends:** ADR 0063 (browser card drag updates).
- **Related:** ADR 0053 (content hashing), ADR 0060 (proposal undo),
  `docs/architecture/workbench.md`, `docs/help/browse.md`.

## Context

ADR 0063 made a drop apply immediately: a deck drop moves every affected note, a tag
drop edits every affected note, and a flag drop changes every card. The learner wants a
confirmation before consequential drops (“you are moving 20 cards into the ‘Embriology’
deck, continue y/n?”) and a way to reverse a mistake. Confirming every small flag or tag
drop would be friction; undo is the better safety net there. Both should be available
without persisting operation history or rewinding the append-only revision counter.

The existing precedents are the deck organize-mode undo — a bounded client-side stack
replayed through normal commands — and assistant proposal undo (ADR 0060), which applies
inverse content operations and never restores old revisions.

## Decision

### Confirmation settings

A per-browser-profile preference (`fsrs-cards.drag-confirm.v1`) controls four values:

| Setting | Default | Meaning |
|---|---|---|
| `deck` | `true` | Ask before moving cards to another deck |
| `tags` | `false` | Ask before adding a tag |
| `flags` | `false` | Ask before changing flags |
| `minCards` | `10` | Only ask when the drop affects at least this many dragged cards |

The Settings panel gains a **Drag and drop** block; changes save immediately and apply to
the next drop because Browse reads the settings at drop time. The threshold applies to
whichever kinds are enabled, so setting it to 1 asks for every enabled kind. There is no
backend settings change.

A dialog opens only when the enabled kind and threshold both match. The drop first
computes the rows that would actually change from the current page:

- **Deck:** cards whose `deck_id` differs from the target and their distinct notes.
- **Tags:** notes that do not already carry the tag and their cards.
- **Flags:** only cards whose flag differs.

A no-op drop shows an inline “already there / already tagged / already flagged” message
and never opens a dialog, calls the API, or enters history. The dialog uses exact counts
and the full deck path, e.g. `Move 20 cards (12 notes) to “Parent::Embriology”?`, with
action-specific **Cancel** and **Move cards / Add tag / Set flag** buttons. Cancel,
Escape, and a backdrop click write nothing. The hint notes that every card of the affected
notes moves. Dialog counts describe the dragged cards, not every sibling card in the
library.

### Forward responses and inverse commands

The three bulk commands now report what changed so the client can build an exact inverse:

- `POST /v1/cards/bulk/flag` → `{cards, changes: [{card_id, previous_flag}]}`
- `POST /v1/notes/bulk/deck` → `{notes, changes: [{note_id, previous_deck_id}]}`
- `POST /v1/notes/bulk/tags` → `{notes, changes: [{note_id, added}]}`

`cards`/`notes` count the items actually changed; `changes` carries only those items.
Three atomic inverse commands, one `UnitOfWork`/commit each, undo a drag:

- `POST /v1/cards/bulk/flag/restore` `{items: [{card_id, flag}]}` → `{cards}`
- `POST /v1/notes/bulk/deck/restore` `{items: [{note_id, deck_id}]}` → `{notes}`
- `POST /v1/notes/bulk/tags/remove` `{items: [{note_id, tags}]}` → `{notes}`

Each validates every id before writing and is user-scoped and all-or-nothing (missing or
foreign ids are 404; empty payloads are 422). Conflicting duplicate restore items (one
card/note with two different targets) are 422. Repeated undo is a no-op returning 0.

- **Flags:** only cards whose current flag differs are written.
- **Deck:** every target deck and note is validated; a deleted previous deck is a 404 and
  nothing moves. Undo moves the note back and retargets its existing cards to the previous
  deck's current preset, exactly like a note-editor deck change. There is no per-card
  preset snapshot: a card whose preset had been overridden independently is not restored
  to that override, and a preset changed on the previous deck since the drag is not
  restored to its old value. FSRS state, `content_hash`, and `revision` are untouched.
- **Tags:** removal uses the note's stored tag ids, not a re-`ensure`, so unrelated tags
  keep their exact rows and legacy/non-NFC names cannot create duplicates. Only the
  recorded `added` tags are removed; the canonical hash is recomputed and `revision`
  increments when it changes. Removing a tag returns the hash to the pre-add value but
  **never decrements revision**; the same applies to redo. Reserved `marked`/`leech` names
  are treated like any other bulk tag.

There is no expected-state CAS in this slice. The history is a short-lived client stack;
a concurrent manual edit between a drop and its undo can be overwritten. That matches the
deck organize-mode undo.

### Undo/redo history

- A successful drop records a `DragAction` built from the response: previous flags,
  previous decks, or tags gained. Undo issues one inverse command. Redo reissues the
  original forward command over exactly the items that changed; its response builds a
  fresh undo entry (so redo never reuses stale previous state).
- Both stacks are in memory, capped at 50 entries, and cleared by a new forward action
  (redo) or by replacing/reloading the panel. Nothing is persisted. The history covers
  drag drops only, not the action bar, export, delete, or the editor.
- A failed undo/redo writes nothing and leaves the stacks unchanged; a 404 entry whose
  card/note/deck no longer exists is discarded so older entries remain usable.
- Messages use the existing inline area: the forward message carries **Undo**, an undo
  message carries **Redo**, and so on (`Undid: <label>.`, `Redid: <label>.`).

### Placement and input

- Undo and Redo are 28px icon buttons in the Browse top toolbar, immediately after the
  search controls' spacer and before the card count, so they remain available with no
  selection. They disable while a stack is empty, a request is running, or a confirmation
  is open; tooltips show the next action's label.
- The success message carries the inline Undo/Redo link.
- Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z (or Ctrl/Cmd+Y) redoes while focus is inside the
  Browse panel. The root `onKeyDown` returns early for inputs, textareas, selects,
  contenteditable, dialogs, menus, and the embedded editor, so native text undo keeps
  working and no other Browse instance reacts.

## Consequences

- A bulk deck move can be confirmed before it happens; flag and tag drops stay fast by
  default. Users who want confirmation for those enable it with the shared threshold.
- Reversing a drag is one request per step and never rewinds revisions, so note identity
  and future sync remain consistent.
- The card/note/deck must still exist when undo runs; a deleted previous deck cannot be
  undone. Preset restoration follows the previous deck's current preset rather than the
  exact preset at drag time.
- The confirmation is client-computed from the visible page; a stale page can make the
  counts approximate, but the server validates and returns the authoritative changes.
- No schema or migration change. The OpenAPI snapshot and generated client gain the
  response fields and three inverse commands; the browser profile gains
  `fsrs-cards.drag-confirm.v1`.
