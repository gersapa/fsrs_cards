---
title: "0114 — Explain refused note-type changes in the picker"
summary: "The Choose Note Type window disabled every target that the server would refuse and replaced that row's note count with the reason. For an Image Occlusion note…"
status: "Accepted"
date: "2026-11-10"
---

# 0114 — Explain refused note-type changes in the picker

- **Status:** Accepted
- **Date:** 2026-11-10
- **Amends:** ADR 0047's rule that the picker disables refused targets.

## Context

The **Choose Note Type** window disabled every target that the server would refuse and
replaced that row's note count with the reason. For an Image Occlusion note this put
“Image Occlusion notes cannot change note type.” beside every other type, which read as an
error list rather than an explanation and prevented selecting a row to inspect it. The
editor already has a modal warning pattern for other type-change consequences.

## Decision

1. The picker never disables a note-type row. Every row stays selectable and shows its
   note count.
2. When a saved note's refused target is chosen (Choose, double-click, or Enter), the
   picker opens an in-window message titled **Cannot change note type** with the existing
   reason and “The note keeps its current type: <name>.”.
3. The rule applies to every refusal from `typeChangeBlocked`: Image Occlusion to or from
   another family, Multiple Choice to another family, and multi-answer MC to single-answer.
4. The picker stays open behind the message. Closing the message (Close, Escape, or the
   message backdrop) returns to the picker, clears the filter, and selects the note's
   current type. The user can choose another target or Cancel.
5. The note type, fields, drafts, and saved note never change. The server's
   `_validate_type_change` 422 remains the safety net.

## Consequences

- Selecting a refused target no longer looks like a permanently broken list; the rule is
  explained only when the user commits to the choice.
- ADR 0047's “picker disables the target with a reason” clauses are amended.
- Existing type-change tests keep passing; new tests cover the Image Occlusion and Multiple
  Choice refusals, the message, and the picker remaining on the current type.
