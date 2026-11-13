---
title: "0028 — Review card-actions menu, flags, burials, and note actions"
summary: "Studying in Anki exposes a per-card menu for quick actions: flag, bury, reset, set due date, suspend, card info, edit, mark/bury/suspend note, create a copy,…"
status: "Accepted"
date: "2026-11-01"
---

# 0028 — Review card-actions menu, flags, burials, and note actions

- **Status:** Accepted
- **Date:** 2026-11-01

## Context

Studying in Anki exposes a per-card menu for quick actions: flag, bury, reset, set due date,
suspend, card info, edit, mark/bury/suspend note, create a copy, and delete the note. The
Review panel had only session controls (pause, end, skip, stats) and a card-level suspension
endpoint. ADR 0027 deferred note-level suspension and burying. The menu must float over the
card instead of reflowing its content, and deck options must not be mixed into it.

## Decision

- The Review panel renders a three-dot `Card actions` button at the bottom-right of the
  card. It opens an absolutely positioned, two-section popover — **Card** and **Note** —
  above the trigger. Opening it never changes the card's layout.
- **Discarded from Anki's menu:** `Options` (it opened deck options, which is a separate
  concept and already reachable from the Decks sidebar), audio actions (this product has no
  audio), and auto advance (a deck option already applied by the Review panel). `Previous
  card info` is included; `Card info` is included as an in-panel dialog.
- **Card section:** Flag (seven fixed colors: Red, Orange, Green, Blue, Pink, Turquoise,
  Purple, plus Clear), Bury card, Reset card to new, Set due date…, Suspend/Unsuspend card,
  Card info, Previous card info. A divider separates these actions from the card's
  **options**:
  - **Priority** — the existing card priority 1–5, listed highest first (Very high → Very
    low) with the configured labels.
  - **Retention** — a card-level desired-retention override chosen from a short list of
    clickable percentage boxes (lowest to highest, one active) or "Inherit" to clear the
    override and use the deck/preset value. The list is user-configurable in Settings:
    one to five whole percentages between 80% and 97%, default 80, 85, 90, 95, 97. Values
    outside that band are rejected. The row shows the resolved percentage; the submenu
    shows the source (card/deck/preset) and separates Inherit from the value boxes.
- **Note section:** Edit note, Mark/Unmark note, Bury note, Suspend/Unsuspend note, Create
  copy, Delete note. Delete and reset never ask twice in a separate window; delete uses a
  two-click confirmation inside the menu.
- **Flags** live in app-owned `card_flags` keyed by `(user_id, card_id)`, so the fsrs-core
  `cards` table is untouched. A flag is an integer 1–7; clearing it deletes the row. The
  review kicker shows a colored dot when flagged.
- **Burials** live in app-owned `card_burials` keyed by `(user_id, card_id)` with
  `until_day` (ISO study day). Burying hides the card from normal, weighted, and ahead
  queues while the current study day is earlier than `until_day`. A bury always expires at
  the next study day; no manual unbury UI is exposed beyond the API.
- **Reset** writes a NEW card state through `uow.cards.save` with the card's current
  version as the compare-and-set guard: step 0, no stability/difficulty/last review, zero
  reps/lapses, due now. Review logs stay append-only. Reset also clears a burial.
- **Set due date** writes the card's `due` instant to the start of the target study day in
  the user's calendar. It accepts a day offset or a `YYYY-MM-DD` date. It is not offered
  for NEW cards: new cards are ordered by creation, and converting one to REVIEW would
  require FSRS initial-stability math that must not be reimplemented outside the engine.
  The menu disables the item for new cards with an explanatory hint.
- **Note suspension and burial** iterate the note's active card definitions and apply the
  existing card-level suspension or the new burial. `suspend note` is idempotent;
  `unsuspend note` clears every card suspension for the note.
- **Mark note** toggles the reserved `marked` tag through the tag repository, preserving
  the note's other tags.
- **Create copy** creates a new note with the same note type, deck, fields, options, tags,
  and priority, then asks the shell to open it in the Notes editor.
- **Edit note** emits `note.editRequested`; the shell focuses the Notes panel (or opens it
  with a `noteId` config) and that panel loads the note into edit mode. Layout schema moves
  to version 5 for the optional `noteId`.
- **Session coherence:** bury, suspend, reset, set due date, note-level bury/suspend, and
  delete skip the affected planned session items so the queue advances. Skipping is the
  session's existing item status; it is not a review and creates no review log.
- All card actions are user-scoped, expose the standard error envelope, and map
  state-invalid requests to 422.

## Consequences

- Migration `0012_card_actions` adds `card_flags` and `card_burials` and moves
  `library_meta.schema_version` to 12; `0013_retention_options` adds the retention choice
  list and moves it to 13. `EXPECTED_SCHEMA_VERSION` becomes 13.
- New endpoints: `GET/PUT /v1/cards/{id}/flag`, `GET /v1/cards/{id}/burial`,
  `POST/DELETE /v1/cards/{id}/bury`, `POST /v1/cards/{id}/reset`, `POST
  /v1/cards/{id}/due-date`, `PUT /v1/cards/{id}/retention`, `POST /v1/notes/{id}/bury`,
  `POST/DELETE /v1/notes/{id}/suspend`, and `PUT /v1/notes/{id}/marked`.
- Priority uses the existing `PATCH /v1/cards/{id}/priority`. Both priority and retention
  update app-owned values without touching FSRS memory state; future reviews use the new
  values.
- Migration `0013_retention_options` adds the per-user retention choice list; Settings
  reads/writes it through `GET/PATCH /v1/settings` (`retention_options`).
- Superseded clauses of ADR 0027: note-level suspension is now implemented, and burying is
  no longer deferred.
- JSON/CSV import-export do not carry flags or burials, matching the existing omission of
  `card_suspensions`.
- The OpenAPI snapshot and generated client are regenerated; the workbench layout version
  is 5.
