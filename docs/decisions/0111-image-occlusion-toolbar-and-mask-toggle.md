---
title: "0111 — Image Occlusion toolbar, mask-editor toggle, and reset"
summary: "Users coming from Anki rely on both actions and on formatting the Header, Back Extra, and Comments fields with the ordinary toolbar."
status: "Accepted"
date: "2026-11-10"
---

# 0111 — Image Occlusion toolbar, mask-editor toggle, and reset

- **Status:** Accepted
- **Date:** 2026-11-10
- **Amends:** ADR 0108
- **Related:** ADR 0035, ADR 0107

## Context

ADR 0108 introduced the built-in Image Occlusion note type and its canvas editor. A later
refinement hid the NoteEditor's ordinary formatting toolbar for this note type so the
canvas could use the full pane height. That diverged from Anki, where the toolbar stays
and hosts two Image Occlusion actions:

- **Toggle Mask Editor** switches between the mask canvas and the note's normal fields.
- **Reset Image Occlusion** asks for confirmation and discards the occlusion.

Users coming from Anki rely on both actions and on formatting the Header, Back Extra, and
Comments fields with the ordinary toolbar.

## Decision

- The standard NoteEditor toolbar remains visible for Image Occlusion notes. Its first
  row gains, only for this note type, **Toggle Mask Editor** (`Ctrl+Alt+Shift+M`, active
  while the canvas is shown) and **Reset Image Occlusion** (disabled until the image field
  holds a `media:` reference).
- The mask editor is shown by default when an Image Occlusion note is opened. Toggling it
  off hides the canvas with `display: none` but keeps it mounted, so zoom, tool, and undo
  state survive the round trip, matching Anki's hidden IO page. The Header, Back Extra,
  and Comments fields render through the ordinary note-editor field renderer, with the
  structural `occlusion` and `image` fields filtered out; the toolbar's formatting,
  focus, and media actions therefore work there unchanged.
- Reset confirms with "Are you sure you want to reset this image occlusion?", replaces the
  occlusion document with an empty document, and:
  - when adding a new note, clears the image field so the picker/dropzone returns;
  - when editing an existing note, keeps the image and only removes the masks and
    annotations.
  It also remounts the canvas so local undo history and view state cannot restore the
  reset document, and switches back to the mask editor view. Header, Back Extra, Comments,
  and tags are never cleared.
- The shortcut is registered on the editor's owner document so the floating browser-card
  window behaves the same as the Notes pane.

## Consequences

- Image Occlusion keeps Anki's two tool areas without duplicating the field editor: the
  fields are the ordinary renderer, and the canvas is one mounted component that can be
  hidden. The toolbar no longer disappears, so the pane's available height is what the
  canvas measures.
- Reset is destructive to masks (and, when adding, to the image) but never silent: it
  requires confirmation, and an existing note retains its image.
- ADR 0108's editor description is amended for the toolbar, toggle, and reset; its data
  model, card generation, and rendering decisions are unchanged.
