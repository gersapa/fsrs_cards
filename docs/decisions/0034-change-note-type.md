---
title: "0034 â€” Changing a saved note's type, and the Note Types panel"
summary: "The Notes panel's Type control was disabled after a note was saved, so a user editing an existing note could not choose a different note type â€” the control…"
status: "Accepted"
date: "2026-11-01"
---

# 0034 â€” Changing a saved note's type, and the Note Types panel

- **Status:** Accepted
- **Date:** 2026-11-01
- **Amended:** 2026-11-03 — name-based mapping and immediate conversion are superseded by positional mapping with Save-time conversion (ADR 0047).
- **Vocabulary:** follows ADR 0031.

## Context

The Notes panel's Type control was disabled after a note was saved, so a user editing
an existing note could not choose a different note type â€” the control looked broken. Anki
handles this with **Change Note Type** (Browser â†’ Edit): it maps each target field to a
source field and replaces the note's cards. Separately, note-type, field, template, and
option editing was only reachable from dialogs inside the Notes panel, with no direct
entry point in the fixed activity bar.

## Decision

### Changing a note type

`PATCH /v1/notes/{id}` accepts `note_type` (the target note type's key). The service:

- Resolves the target type for the current user and refuses an unknown one (404).
- **Maps fields by name**: every target field takes the source value with the same name;
  unmatched target fields become empty and unmatched source fields are dropped. If the
  caller sends `fields` with the type change, those values are used for the target fields
  and unknown names are rejected. Anki maps fields explicitly in its dialog; name
  mapping is the v1 rule and the UI states it.
- **Replaces cards**: the note's active card bindings are soft-deleted (review history
  stays append-only) and new cards are generated from the target templates. New cards
  start with fresh FSRS state, the note's card priority (or the requested one), and the
  note's common retention override. A target that generates no card â€” for example Cloze
  without any `{{cN::â€¦}}` deletion â€” is refused with a 422 and nothing changes.
- Validates the converted values against the target type like any other save: a required
  target field left empty is a 422 and nothing changes.
- Keeps the deck, tags, and options rows. Switching to a multiple-choice type without
  options is allowed; the editor shows the options fieldset so the user can author them.
  Leaving a multiple-choice type soft-deletes the note's option rows, so no card is left
  behind that no longer presents them.
- Rebuilds the note view; the Notes panel reloads the note and refreshes the preview.

The Type and Deck controls stay available in both new and edit modes. Choosing a
different type converts the note; choosing the same type is a no-op.

**Mapping warning:** because v1 maps fields by name, a conversion can discard values. The
Notes panel shows a confirmation dialog first when the target note type has a different
number of fields **or** when any non-empty current value has no same-named target field â€”
equal counts with disjoint names lose just as much data. The dialog states both field
counts, lists the values that will not map, and requires an explicit **Change note type**.
The server always performs the conversion it is asked for; the warning is a client-side
guard.

### Note Types panel

A new activity-bar item **Note types** (activity `noteTypes`, panel `note-types`) gives
direct access to note-type configuration. Layout:

- **Left:** a filterable note-type list with note counts and Newâ€¦ / Renameâ€¦ / Delete.
- **Right:** the selected type's name, kind, note count, and built-in/custom badge, with
  three tabs:
  - **Fields** â€” the shared `FieldsEditor` (add/delete/rename/reposition, description,
    font, size, sort field, RTL, HTML editor, collapse, search exclusion).
  - **Templates** â€” the shared `TemplatesEditor` (card types: add/rename/remove/
    reposition, front/back text, insert field, generate-when, typed answer, preview).
  - **Options** â€” LaTeX header/footer and dvisvgm.
- Saves use the same endpoints as the dialogs; both surfaces share the editor components,
  so behaviour cannot drift. The panel is a normal dockview panel and the activity opens
  or focuses it.

## Consequences

- API contract: `NoteUpdateSchema.note_type`; the api-client types regenerate.
- Layout schema version 6 adds the `noteTypes` activity and `note-types` panel; the
  v5 â†’ v6 migration is an identity migration.
- Changing a note's type while a session is active leaves that session's old items
  pointing at soft-deleted cards; the next session build uses the new cards. Sessions
  are not rewritten.
- The Notes panel's Fields/Cards dialogs are thin frames around the shared editors; the
  duplicated inline implementations were removed.
- Docs: this ADR plus the brief, workbench architecture, help pages, CLAUDE.md, and the
  roadmap.
