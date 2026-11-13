---
title: "0073 — Fast Add note capture"
summary: "Creating a card required opening the full Notes editor, choosing a note type, filling a two-pane form with template previews, and saving. That friction…"
status: "Accepted"
date: "2026-11-05"
---

# 0073 — Fast Add note capture

- **Status:** Accepted
- **Date:** 2026-11-05
- **Related:** ADR 0014 (sessions), ADR 0030 (note types), ADR 0032 (field
  customization), ADR 0038 (single-pane workspace), ADR 0074 (optional answer),
  ADR 0075 (semantic suggestions), `docs/architecture/workbench.md`.

## Context

Creating a card required opening the full Notes editor, choosing a note type, filling a
two-pane form with template previews, and saving. That friction suppresses the habit of
capturing a question the moment it appears. Most captures are a simple question and an
optional answer; decks, tags, priority, retention, and templates are decisions that can
wait or be inferred.

## Decision

- Add a shell-owned **Fast Add** modal. The activity bar's existing circular **+**
  (`data-testid="add-note-shortcut"`) opens it; the divider-separated **Note Editor**
  shortcut still opens the full editor. A command-palette entry and
  `Ctrl/Cmd+Alt+N` open the same dialog. The shortcut ignores composition, auto-repeat,
  and Windows AltGr.
- The dialog contains two auto-growing single-line-height textareas (question and
  optional answer), a deck selector, and a comma-separated tags input. There is no note
  type picker, preview, priority, or retention control.
- The note type is the first compatible type returned by `GET /v1/note-types`: a
  template-derived `kind` of `basic` with one or two fields. Values map by field ordinal,
  never by the note-type key or field name. The resolved type's name is shown as a muted
  chip. If no type is compatible, Save is disabled and the dialog offers the full
  editor.
- The deck starts from the active pane's context (Decks overview selection, Review
  card, or the last sidebar deck selection), then the profile's last Fast Add deck, then
  the root `Default` deck, then the first deck. Notes always require a deck because the
  API has no server-side default.
- Keyboard: Tab/Shift+Tab move in native order (question → answer → deck → tags → Save);
  Enter inserts a newline in the textareas, while Enter on Save or in the tags input
  saves. `Ctrl/Cmd+Enter` saves from anywhere and `Ctrl/Cmd+Shift+Enter` saves and
  closes. Escape closes and restores focus to the element focused before opening.
- A successful save emits `note.saved` and `cards.changed`, keeps the dialog open,
  clears the question, answer, tags, and suggestions, keeps the deck and type, and
  focuses the question for the next capture. A short inline “Saved to …” message and a
  polite live region confirm the write.
- Unsaved text is retained in memory per profile for the mounted session (never
  localStorage) and cleared after a successful save. A double-submit guard prevents two
  notes from one chord.
- Errors keep every input: 404 reloads decks/types and focuses the deck, 422 shows the
  server message, and a network failure says the draft is kept.
- The last deck used is stored under a user-scoped key
  (`fsrs-cards.fast-add.last-deck.v1.<user_id>`) and validated against the live deck
  list.
- No help button or help topic: the dialog is intentionally chrome-free.

## Consequences

- The activity-bar `+` no longer opens the full Notes editor or warns when the active
  pane has no deck; it always opens Fast Add. Existing shell E2E tests change.
- Fast Add creates only basic question/answer cards. Cloze, Multiple Choice, custom
  note types, retention, and priority remain full-editor work.
- The save path is the same `POST /v1/notes` and `ContentService` transaction as the
  editor; no new write endpoint, schema change, or FSRS behavior.
- Draft text lives only in the page's memory, so a reload loses an unsaved capture;
  there is no global OS-level hotkey in this version.
