---
title: "0029 — Note editor preview, card options, and note-level card defaults"
summary: "The Notes panel was a library browser: a left pane with a deck filter and note list, and a right form. Anki's Add window instead shows a live card preview…"
status: "Accepted"
date: "2026-11-01"
---

# 0029 — Note editor preview, card options, and note-level card defaults

- **Status:** Accepted
- **Date:** 2026-11-01
- **Amended:** 2026-11-04 — fields render Markdown and a sanitized safe-HTML subset
  (ADR 0058); the plain-text rendering statements no longer apply.

## Context

The Notes panel was a library browser: a left pane with a deck filter and note list, and a
right form. Anki's Add window instead shows a live card preview beside the editor, with
Type and Deck selectors on top, retention/priority controls, a formatting toolbar, and
Fields/Cards menus. The product brief keeps a single workbench UI and the content model
defines notes as authored content with a deck and fields; it does not define rich text,
custom note-type editing, or a separate note-level retention scope.

## Decision

- **Layout:** the Notes panel is a create/edit window, not a library list. It opens with a
  fresh draft (or the note passed by `note.editRequested` / the `noteId` panel config).
  There is no left deck filter.
  - Top bar: Type, Deck, a **Retention** chip, a **Priority** chip, New note, Open note…,
    and the pane-layout toggle. Every field has its label above a uniform 32px control;
    labels share one baseline and all controls share the same height.
  - Left: a live preview of the selected generated card, showing **Front** or **Back**
    selected by a segmented toggle at the bottom of the preview. Card tabs appear only
    when the note generates more than one card (labeled `Card N`, or `Cloze N` for cloze
    ordinals); a single card needs no tab. The preview kicker is the note type name.
  - Right: the editable fields, multiple-choice options, tags, and actions (Create note /
    Save changes / Cancel / Delete note).
- **Open note…:** a compact searchable note picker in the top bar preserves access to
  existing notes without reintroducing a library pane.
- **Preview is client-side** and mirrors the built-in render kinds (basic template
  substitution, cloze `[...]` masking, multiple-choice options with the correct answer).
  It updates as fields change and never writes a review or card state.
- **Fields… and Cards…** open dialogs modeled on Anki's Fields and Card Types windows.
  - **Fields for {note type}:** the numbered field list, Add/Delete/Rename/Reposition,
    Description, Editing Font, and the five Anki options (sort field, RTL, HTML editor,
    collapse, exclude from search). The dialog is an inspector: fields are code-defined,
    so Add/Delete/Rename/Reposition and Save are disabled with an ADR 0004 note;
    Description, font, and options are shown read-only. Double-clicking a field (or Focus
    field) closes the dialog and focuses that field in the editor.
  - **Card types for {note type}:** the Card Type selector, Options, Front Template /
    Back Template / Styling tabs, a read-only template pane, and a Front/Back preview with
    a card selector and saved-card state/delete actions. Template editing is deferred
    (ADR 0004); the templates shown are the built-in render definitions
    (`{{front}}`/`{{back}}`, `{{cloze:text}}`, multiple-choice prompt/correct options).
  - Neither dialog edits note types or templates: ADR 0004 leaves a custom
    note-type/template editor for a future template-language decision.
- **Text editing toolbar:** plain-text actions only — Fields…, Cards…, Cloze (for Cloze
  notes; wraps the selection in `{{cN::…}}` with a 1–9 ordinal), Clear field, and a
  focused-field character count. Rich-text formatting is deliberately not implemented:
  fields are validated and rendered as plain text, so bold/italic markup would be
  ambiguous and needs its own storage/sanitization decision.
- **Note-level card options:** the Retention and Priority chips apply to every card the
  note generates.
  - Priority uses the existing card priority (1–5) and is applied to all of the note's
    cards.
  - Retention is a card-level override in 80–97% (or Inherit) applied to all of the note's
    cards. There is still no note-level row in the resolution chain; the editor writes
    each card's `retention_override`. `NoteOut` exposes the common value and a
    `retention_mixed` flag when saved cards disagree.
  - The Retention menu lists the user's configured choices only (Settings, ADR 0028),
    plus Inherit.
- **Resizable panes:** a vertical separator between preview and editor is draggable
  (20–70% preview) and keyboard-adjustable with arrow keys. The pane-layout icon cycles
  **split → preview only → editor only**. Width and mode are remembered per browser
  profile; the separator is hidden when the panel stacks below 860px, leaving the cycle
  icon as the quick preview/editor switch.
- **Width:** the editor form fills the available editor pane; there is no fixed 78ch cap.
- **Save semantics:** changing fields never touches FSRS memory state. Retention and
  priority are the only scheduling-adjacent values the editor writes, and they only
  affect future reviews. A retention value is sent only when the user changed it, so
  saving fields does not overwrite individually mixed card overrides.

## Consequences

- `NoteCreateSchema`/`NoteUpdateSchema` gain `retention_override` (0.80–0.97); updates use
  an explicit-null change flag. `NoteOut` and `CardOut` expose the override;
  `NoteOut.retention_mixed` reports disagreement.
- The Notes panel no longer lists notes or filters by deck. E2E specs use Open note… for
  note lookup and the preview for post-save assertions.
- Playwright runs with one worker: one local profile backs the library, so specs must not
  race on the one-active-session rule or shared decks.
- JSON import/export already carries each card's `retention_override`; no new export field
  is required for note-level retention.
