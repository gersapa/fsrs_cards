---
title: "0277 — Fast Add saves with Ctrl/Cmd+S"
summary: "Fast Add saves only with Ctrl/Cmd+S, matching the workbench's shared save chord, and no longer saves with Ctrl/Cmd+Enter."
status: "Accepted"
date: "2026-12-21"
---

# 0277 — Fast Add saves with Ctrl/Cmd+S

- **Status:** Accepted
- **Date:** 2026-12-21
- **Related:** ADR 0073 (Fast Add note capture), ADR 0107 (Fast Add image
  paste/drop), ADR 0256 (global Quick Add overlay).

## Context

Fast Add saved from anywhere with `Ctrl/Cmd+Enter` and saved-and-closed with
`Ctrl/Cmd+Shift+Enter`, while `Ctrl/Cmd+S` also saved through the workbench's
shared save chord. The footer hint advertised `Ctrl+Enter`, which differs from
every other editable surface in the workbench and from the browser habit of
`Ctrl/Cmd+S` for saving a form.

## Decision

- **Ctrl/Cmd+S is the save chord.** In Fast Add it saves and stays open, waits
  while media uploads are in flight, and is shown in the footer hint and the
  Save button's `aria-keyshortcuts`.
- **Ctrl/Cmd+Enter no longer saves.** Both the plain and Shift chords are
  ignored, leaving their normal textarea behavior and the per-profile draft
  intact. Enter still inserts a newline in a textarea, saves on the Save
  button, and saves in the Tags input.
- **No save-and-close chord.** Closing Fast Add is still Escape or Ctrl/Cmd+W,
  and closing keeps the unsaved draft.
- No backend, schema, API, scheduler, or storage change.

## Consequences

- One save shortcut applies across the note editor, note-type dialogs, profile
  dialogs, and Fast Add.
- Help, keyboard-shortcut, shell architecture, and test documentation list
  Ctrl/Cmd+S as the Fast Add save chord.
