---
title: "Promote the current note types to built-in formats"
summary: "The active library's Basic family, Uworld family, custom helper Basic, and modified Multiple Choice become the shared built-in defaults; user copies are left intact."
status: "Delivered"
date: "2026-11-26"
adrs: "0208"
schema: "56"
---

# Promote the current note types to built-in formats

## Objective

Make the note types currently customized in the active profile the factory
formats: the shared built-in rows and the code constants, so new libraries,
newly seeded built-ins, and future factory restores use them, while every
user-owned copy and its notes stay intact.

## Changes

- `note_types.py` promotes the full Basic family, Multiple Choice, Uworld Qbank,
  and adds two factory types: **Basic with user and AI note field**
  (`basic_user_ai_note`) and **Uworld Tests** (`uworld_tests`).
- Basic gains a `source` field; Basic + Reversed takes its current name; the
  Multiple Choice `correct` field becomes collapsed and excluded from search;
  field metadata (Segoe UI 13) follows the active copies. The custom-only types
  are appended after Uworld Qbank so the four legacy built-in ids are unchanged.
- Migration `0058_promote_builtin_note_types` syncs the shared rows, inserts the
  new built-ins, and bumps the schema to 56. It never touches `user_id`-owned
  rows. The downgrade restores the prior shared rows and removes the new types.
- No notes move between the custom types and the new built-ins.
- No frontend, API, or scheduler change.

## Not in this slice

- No general factory-restore button for materialized Basic/Uworld types; the
  existing Multiple Choice factory restore is unchanged.
- The custom `Basic with user and AI note field` and `Uworld Tests` remain as
  user-owned types alongside the new factory types.
- No automatic search/browser projection rebuild for shared built-ins.

## Verification

- `uv run ruff check .` and `uv run mypy src` pass.
- `tests/integration/test_migration_0058.py` passes: shared rows sync, the new
  built-ins insert, a user copy is untouched, and the downgrade restores.
- The migration chain and schema-version tests pass at **56** /
  `0058_promote_builtin_note_types`.
- Built-in note-type, content, sessions, and transfer suites pass with the new
  keys, Basic `source` field, and Basic + Reversed name.
- `pnpm docs:generate` and the documentation test pass.
