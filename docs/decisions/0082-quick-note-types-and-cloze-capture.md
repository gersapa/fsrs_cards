---
title: "0082 — Quick note types and cloze capture in Fast Add"
summary: "Fast Add (ADR 0073) always took the first compatible basic note type and could only author a question and an answer. Cloze notes required the full editor. The…"
status: "Accepted"
date: "2026-11-05"
---

# 0082 — Quick note types and cloze capture in Fast Add

- **Status:** Accepted
- **Date:** 2026-11-05
- **Related:** ADR 0030 (note-type management), ADR 0032 (field customization and
  copy-on-write), ADR 0073 (Fast Add), ADR 0074 (optional answer), ADR 0080 (search
  settings), `docs/architecture/workbench.md`, `docs/help/note-types.md`.

## Context

Fast Add (ADR 0073) always took the first compatible basic note type and could only
author a question and an answer. Cloze notes required the full editor. The user wants a
fast note-type selector: every note type gets an **Include in quick note type selector**
option, all marked types appear, and Basic and Cloze are marked by default. Cloze capture
needs a braces icon that wraps the selected text in a cloze deletion.

## Decision

- **Storage.** Schema 29 (migration `0029_quick_add_note_types`) adds
  `note_types.quick_add` (NOT NULL, default false) and a nullable per-user
  `note_type_user_prefs.quick_add` override, following the `allows_multiple_correct`
  pattern. The effective value is `coalesce(pref.quick_add, note_types.quick_add)`.
  The migration marks the shared `basic` and `cloze` built-in rows true; every other
  built-in, custom type, and new clone starts false.
- **Options UI.** Both note-type Options surfaces (the Note Types panel tab and the
  Manage dialog's **Options…**) show **Include in quick note type selector** and save it
  through `PUT /v1/note-types/{id}/options`. Any note type may be checked. When Fast Add
  cannot author the type, the options surface says it will be hidden there.
- **Eligibility.** Fast Add offers marked types that it can author: a `basic` type with
  at least one field whose fields after the first two are optional (Fast Add fills the
  first two and leaves the rest empty), or a `cloze` type with exactly one field whose
  template names that field. Multiple Choice, three-or-more-field basic types, and multi-field cloze types
  stay in the full editor.
- **Fallback.** If no visible type is marked at all, Fast Add offers every eligible type,
  so capture is never blocked (for example after a pre-0082 copy-on-write of Basic). If
  types are marked but all are ineligible, the selector is empty and the dialog shows its
  blocker with **Open Note Editor**.
- **Selector.** The dialog's existing lower-left note-type chip becomes an interactive
  native `<select aria-label="Note type">` styled as that chip; it lists the eligible
  types. The question is still auto-focused, and the Tab order is question → answer/deck →
  tags → Save. The chip is intentionally outside that order (`tabIndex={-1}`) because it
  is changed infrequently and Fast Add is a speed surface; it remains mouse-operable and
  exposed to assistive technology. Basic is the initial default. Once the user picks Cloze
  (or another quick type), that choice is stored by `note_type_id` under
  `fsrs-cards.fast-add.last-type.v1.<user>` and stays selected until they change it. A
  hidden, deleted, or newly ineligible type falls back to the first basic-family type,
  then the first available.
- **Cloze.** A single-field cloze type renders one textarea labelled with its template
  field (normally **Text**) and no answer row. A braces icon at the top-right wraps the
  selection in `{{cN::…}}`; with no selection it inserts `{{cN::text}}` and selects
  `text`. The ordinal is one past the highest existing deletion. The button preserves
  the textarea selection and restores the caret; it sits before the textarea in DOM so
  forward Tab from the question still goes to the deck. The dialog validates at least one
  deletion before calling the API.
- **Type switching.** Question/answer/tag/deck state is retained; switching to Cloze
  hides the answer but keeps it in memory, and switching back restores it. Cloze payloads
  send only the single template field.
- **Copies and imports.** Materializing a built-in copies the effective `quick_add` to the
  new user-owned type; creating a new clone defaults false. Data-only migration `0031`
  backfills copies created before this decision: when a user has hidden the shared Basic
  or Cloze, that user's same-family copy with notes (or the shared display name) is marked.
  Library JSON export/import carries the flag on custom note types and on
  `note_type_prefs`; old payloads without it default to false for custom types and to the
  base row for built-in overrides.

## Consequences

- Migration `0029`; schema head becomes 29 at that step (the current repository head also
  carries later migrations). `NoteTypeOut.quick_add` and the options request change the
  OpenAPI snapshot and generated client.
- The options UI gains one checkbox and one compatibility note. The automation bridge
  does not expose the flag; it remains a Fast Add/editor concern.
- Existing user-owned copies of Basic or Cloze created before this decision start
  unmarked; the all-compatible fallback keeps them usable, and the user can mark the copy.
- Marked ineligible types remain stored but never appear in Fast Add.
- Fast Add still does not author Multiple Choice or complex multi-field note types;
  those remain full-editor work.

## Alternatives considered

- A prefs-only column would not persist for user-owned note types, whose options live on
  `note_types`; storing it there also lets a materialized copy inherit the choice.
- Server-side eligibility validation was rejected: it would make an existing marked type
  unsaveable when its fields later become ineligible. The UI filters instead and explains.
- Always offering every eligible type was rejected because it would ignore the option;
  the fallback applies only when nothing is marked.
