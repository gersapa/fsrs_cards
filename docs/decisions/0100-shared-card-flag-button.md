---
title: "0100 — Shared card-flag button across Review and both editors"
summary: "Flags are app-owned per card (card_flags, keyed by user and card) and are edited today only from Review's card-actions popover and the Browser's bulk actions.…"
status: "Accepted"
date: "2026-11-09"
---

# 0100 — Shared card-flag button across Review and both editors

- **Status:** Accepted
- **Date:** 2026-11-09
- **Related:** ADR 0028 (review card actions), ADR 0043 (six-color flag palette),
  ADR 0035 (editor toolbar), ADR 0039 (embedded Browser editor),
  `docs/architecture/workbench.md`, `docs/help/note-editor.md`, `docs/help/browse.md`.

## Context

Flags are app-owned per card (`card_flags`, keyed by user and card) and are edited today
only from Review's card-actions popover and the Browser's bulk actions. The Notes editor
and the Browser's embedded/floating card editor neither show the current card's flag nor
offer a way to change it. The flag labels and palette were also duplicated between Review
and Browse.

A Browser row is a card. The editor received only the note id and always reset its Card
type selector to the first card, so opening the editor from a Reverse or Cloze row could
show a different card than the one selected. `CardOut` deliberately carries no flag, so
the editor also had no card-level flag state.

## Decision

- A shared `FlagButton` (with shared flag constants, labels, and the last-used-color
  preference) is rendered in three places: Review's card footer beside the existing
  card-actions menu, and the top action bar of the full Notes editor and the Browser's
  embedded/floating editor.
- Clicking once toggles the flag. Turning it on uses the last palette color chosen in this
  browser profile (`fsrs-cards.flags.last.v1`), defaulting to Red. Turning it off sends
  flag 0. Choosing a color in the existing menus updates the same preference.
- Double-clicking the button opens a palette of Red, Orange, Green, Blue, Yellow, White,
  and No flag. ArrowDown or the context-menu key opens it from the keyboard; Escape,
  outside pointer, scroll, and resize close it. A short delay lets the second click win,
  so a double-click never writes twice.
- The palette exposes only 0–6. A legacy stored 7 remains visible, is cleared by a single
  click, and is not offered as a choice.
- Review keeps its kicker dot as an at-a-glance indicator and keeps the in-menu swatches.
  Browse keeps its bulk flag actions, drag targets, and filter facet.
- The editor maps the previewed card to a saved card by `(template, ordinal)` and reads
  and writes the flag through the existing `GET/PUT /v1/cards/{card_id}/flag` endpoints.
  It fetches the note's card flags in parallel when the note loads and refreshes them on
  `cards.changed`, without reloading the note or discarding an unsaved draft. A new note,
  or a previewed card that has not been saved yet, shows a disabled button with a hint.
- The Browser passes the selected row's `card_id` into the editor, which selects the
  matching preview card once. Changing the editor's Card type selector later moves both
  the preview and the flag target; it does not change the Browser row selection. The
  floating editor window opens on the card the embedded editor was showing.
- The full Notes panel has no Browser row, so it keeps opening on the first card.
- No database, OpenAPI, or generated-client change is required.

## Consequences

- The flag can be seen and changed while authoring or browsing, without leaving the
  editor, and every surface uses one palette and one last-used preference.
- Opening the editor from a card row now matches the row's card type instead of always
  showing the first card.
- Loading a note performs one flag read per saved card; notes have a small number of
  cards. A bulk read can replace this if a note ever has enough cards to matter.
- Flag changes remain independent of note content: they do not mark the note dirty and
  never touch FSRS state.
- The duplicated flag label/palette constants collapse into `shell/flags.ts`; Browse
  re-exports them so existing imports stay valid.
