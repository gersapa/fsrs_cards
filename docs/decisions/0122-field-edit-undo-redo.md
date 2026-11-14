---
title: "0122 — Field-text undo/redo in the note editor"
summary: "The note editor's toolbar inserts Markdown and media references by replacing a textarea's selected range. Browser-native textarea undo covers typing, but it…"
status: "Accepted"
date: "2026-11-11"
---

# 0122 — Field-text undo/redo in the note editor

- **Status:** Accepted
- **Date:** 2026-11-11
- **Amended by:** ADR 0126, which replaces the field textarea with a source-preserving
  CodeMirror editor. The snapshot model, grouping, boundaries, and reset points are
  unchanged; the Ctrl/Cmd+Z listener now matches the field wrapper and caret restoration
  goes through the field handle.

## Context

The note editor's toolbar inserts Markdown and media references by replacing a textarea's
selected range. Browser-native textarea undo covers typing, but it does not reliably cover
those programmatic updates, so a user who inserts a link, image, or formatting marker has
no dependable way back. A related layout bug surfaced in ADR 0121: a double-click selects
the word **plus the following space**, and replacing the whole selection with
`[text](media:<uuid>)` deleted the space (`word next` became `[word](media:…)next`).

## Decision

### Scope

Undo/redo covers **field text only** in the open draft: typing, paste/drop, the formatting
toolbar, external and media links, image uploads, cloze insertion, clear-field, and
correct-answer marks. Tags, deck, note type, retention, priority, Save/Delete, and media
library operations stay outside the history. A future whole-draft history can extend the
same model to tags and legacy Multiple Choice option rows.

### Model and grouping

`FieldHistory` (`apps/workbench/src/noteEditor/fieldHistory.ts`) is a bounded stack of
whole-field-map snapshots, 100 steps deep. Snapshots are stored by reference; every field
update creates a new map, so earlier snapshots are never mutated.

Typing coalesces into runs of about 700 ms: one undo removes a burst rather than one
character. Toolbar actions are explicit `commitFields(..., { boundary: true })` steps, and
a boundary also closes the run so typing immediately afterward is its own step. Moving
focus between fields breaks the run. Every commit records the map **before** the edit and
then replaces the state; undo and redo replace the map directly and never record
themselves.

Undo/redo restores focus to the changed field and places the caret at the first difference
between the two values, or at the end when one value is a prefix of the other.

### Reset boundaries

History is cleared when a note is opened or created, the note type changes, the Fields…
dialog renames/removes fields, and after a successful Save. A Save that returns while the
user is still typing does not overwrite the newer text and does not clear its history.
Image Occlusion canvas edits reset the text history because the canvas keeps its own
undo/redo and a stale whole-map snapshot could otherwise revert masks; the toolbar's
Undo/Redo buttons are disabled while the mask editor is visible.

### Shortcuts

While one of the editor's own field textareas is focused, Ctrl/Cmd+Z undoes,
Ctrl/Cmd+Shift+Z redoes, and Ctrl/Cmd+Y also redoes. The listener is attached to the
editor body element, so it moves with a pane detached into a popout window, and it checks
`data-field-editor`/`data-field-name` rather than `instanceof` to survive the popout's
window realm. Tags inputs, inserted dialogs, the Media picker, and the Image Occlusion
canvas keep their native or own-key behavior.

### Whitespace

Inline replacement trims leading and trailing whitespace from the selected range while
leaving it in the field. This applies to every insertion through
`insertAtCapturedSelection` (media links, image uploads and paste/drop, rules, ™),
`wrapSelection` (bold, italic, underline, strike, highlight, colour, external links,
image URLs), and `wrapCloze`. A double-clicked `"beta "` therefore becomes
`"**beta** "` / `"[beta](media:…)" + " "` instead of consuming the space. An
all-whitespace selection collapses to its start.

## Consequences

- No schema, API, or stored-format change. The history is per editor instance and is not
  persisted.
- Undoing an image upload removes its Markdown reference but not the stored blob; the
  Media Library reports it as unused and the existing delete-unused flow cleans it up.
- Native textarea undo is replaced only inside the editor's field textareas, which is what
  keeps toolbar insertions and typing on one coherent stack. After ADR 0126 the same
  applies to the CodeMirror field wrapper: its own history is not installed, and the
  capture-phase shortcut listener routes to `FieldHistory`.
- Whole-draft undo (tags, legacy option rows, deck/type/retention) is future work; the
  history model is ready for a larger snapshot.
