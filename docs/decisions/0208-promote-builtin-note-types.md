---
title: "0208 — Promote the current note types to built-in formats"
summary: "The active library's Basic family, Uworld family, custom helper Basic, and modified Multiple Choice become the shared built-in defaults; user copies are left intact."
status: "Accepted"
date: "2026-11-26"
---

# 0208 — Promote the current note types to built-in formats

- **Status:** Accepted
- **Date:** 2026-11-26
- **Related:** ADR 0032 (materialized built-ins), ADR 0197 (template-driven
  back face).

## Context

The active local profile contains the owner's customized note types. Editing a
built-in materializes a user-owned copy, so those edits live in copies and in
custom types rather than in the shared factory rows. The owner wants the current
definitions to become the factory formats, including for existing libraries,
while keeping every user-owned copy and its notes.

The promoted set:

- `basic` gains the `source` field and its field metadata.
- `basic_reversed` takes the current name **Basic + Reversed**.
- `basic_type_in_answer` keeps its current definition.
- `multiple_choice` gains the current `correct` field flags (collapsed and
  excluded from search) while keeping the factory name **Multiple Choice** (the
  local `(modif)` suffix is not promoted).
- `uworld_qbank` keeps its templates and CSS and gains the current field
  metadata.
- New built-ins **Basic with user and AI note field** (`basic_user_ai_note`)
  and **Uworld Tests** (`uworld_tests`) are added from the custom types.

## Decision

- **Full note-type snapshots** are promoted: fields and field metadata,
  templates and CSS, answer mode/required fields, choice configuration, names,
  order, and note-type flags.
- **Matching built-ins keep their fixed ids and keys.** User-owned copies keep
  their own ids and are never rewritten. The new built-ins get fixed ids
  (`…0009`/`…000a` note types, `…1901`/`…2001` templates) and are appended after
  Uworld Qbank so the four legacy types keep their ids.
- **Migration `0058_promote_builtin_note_types`** syncs the shared built-in rows
  and inserts the new types; it bumps the schema to **56**. The downgrade
  restores the previous shared rows and removes the new built-ins.
- **Names:** matching built-ins use their factory names; the local `(modif)`
  suffix is dropped. The new types use the current names with `AI` capitalized.
- **Notes never move.** The custom `Basic with user and AI note field` and
  `Uworld Tests` remain as user-owned types alongside the new factory types.
- **No frontend or API contract change.** The note-type picker reads the new
  built-ins from the existing API; the only factory-restore action remains the
  Multiple Choice one, whose constants match the promoted template.

## Consequences

- New libraries seed the updated built-ins, and existing libraries receive the
  shared-row updates on their next migration.
- The owner's materialized Basic/Uworld/Multiple Choice copies and the custom
  helper types keep their notes; the new built-ins are available for new notes.
- Shared built-ins with existing notes may have stale derived browser/search
  projections until the app rebuilds them.
- A materialized type's **Restore to Default** still restores its saved
  template, not the new factory definition; a general factory-restore action is
  out of scope.
- `test_migration_0058` covers the shared-row sync, user-copy preservation, new
  built-ins, and downgrade; the migration chain and built-in note-type tests
  cover the schema and templates.
