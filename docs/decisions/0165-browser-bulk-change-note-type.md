---
title: "0165 — Browser bulk Change Note Type"
summary: "Add Change Note Type to the Browser row and Notes menus for the whole selection, reusing the positional mapping and card regeneration of the existing note update."
status: "Accepted"
date: "2026-11-20"
---

# 0165 — Browser bulk Change Note Type

- **Status:** Accepted
- **Date:** 2026-11-20
- **Related:** 0034 (Change Note Type), 0114 (explain refused note-type changes),
  0158 (Browser whole-match selection), 0162 (Browser identifier columns).

## Context

The Browser row menu and Notes menu had no working **Change Note Type** action. The
Notes editor can convert one saved note, but a library can contain many notes whose type
must move at once — for example, a UWorld import that created a duplicate note type
(`Uworld Qbank (imported 2)`) while an existing `Uworld Qbank` type already exists. The
Notes menu listed **Change Note Type…** as a `soon` placeholder, so the only path was to
open and save each note individually.

The backend already supports the operation. `PATCH /v1/notes/{note_id}` with `note_type`
runs the directional checks, maps fields positionally (when `fields` is omitted),
regenerates the note's cards from the target templates, and keeps review history
append-only.

## Decision

- **Entry points.** The Browser row context menu gains **Change Note Type…** for the
  current selection, and the Browse menu's Notes → **Change Note Type…** becomes live.
  Both act on every selected note, deduplicated across the cards of a note, including a
  whole-match selection. Right-clicking a row inside a multi-selection — including a
  whole-match selection — keeps that selection; bulk row-menu items use all of it, while
  single-row items use the clicked row or stay disabled.
- **Dialog.** One dialog picks the target note type and explains the positional mapping:
  source type names and per-type note counts, the target field count, values that will be
  dropped, and the cross-to-Multiple-Choice warning. It uses
  `noteTypeChangeBlocked` from the shared note-editor mapping module, so Image Occlusion
  and Multiple Choice restrictions match the editor. If any selected source type is
  blocked, the confirm button is disabled and the reason is listed.
- **Apply.** On confirm the Browser sends one `PATCH /v1/notes/{note_id}` per distinct
  note with bounded concurrency (four, via the existing `runBounded`). It does not add a
  bulk backend endpoint: each note keeps its own transaction, validation, card
  regeneration, and error. On success it clears the selection, closes the card editor,
  clears the dialog, shows the changed-note count, and refreshes the table and sidebar.
- **Other bulk actions.** The Cards menu's **Reschedule…** and **Reschedule from
  History…** no longer reject a whole-match selection: every match row carries its due
  day, state, and priority, so the shared reschedule dialog opens for the full selection.
  The row-menu suspend, bury, reset, flag, mark, tag, deck, delete, review, export, and
  assistant items already operate on the selection.
- **Refresh.** A new `noteTypes.changed` workbench event refreshes the Browse sidebar and
  the Note Types panel. The Note Types panel emits it after clone, rename, import,
  delete, restore, and saved options/fields/templates, so the Browse Note Types section
  no longer stays stale after type management.
- **Partial failure.** `runBounded` stops at the first error but earlier notes may have
  changed; the error is shown in the still-open dialog and both surfaces refresh. A
  retry with the remaining selection is safe.

## Consequences

- A large selection costs one request per note. The operation is bounded and each note's
  transaction is independent, so a single invalid note reports its error without a
  library-wide transaction.
- The target type must be valid for every selected source type; the dialog refuses the
  whole selection rather than silently skipping blocked notes.
- Cards are regenerated, so their `card_id` values change and the embedded editor is
  remounted. Review logs remain append-only.
- No schema, migration, or API contract change is required.
