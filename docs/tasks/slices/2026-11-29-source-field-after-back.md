---
title: "Source field on every built-in and after the back"
summary: "Every built-in note type gains an optional source field and ends its back with the source after a blank line; the answer-only render strips it for typed answers and exports."
status: "Delivered"
date: "2026-11-29"
adrs: "0213"
schema: "62"
---

# Source field on every built-in and after the back

## Objective

Make `source` a uniform built-in note-type field and show it on every card back
after the answer, separated by a blank line. The Basic back was the missed
case: Basic already had the field, but its stock template never rendered it.

## Changes

- **Fields:** Basic + Reversed, Basic (optional reversed card), Basic (type in
  the answer), Cloze, Multiple Choice, and Image Occlusion gain the optional
  `source` field. Basic, Basic with user and AI note field, Uworld Qbank, and
  Uworld Tests already had it.
- **Positional order:** `source` sits at ordinal 2 (after `back`) in the Basic
  family; `add_reverse` moves to ordinal 3 in Basic (optional reversed card) so
  positional note-type conversion keeps source aligned.
- **Back templates:** the Basic family, Multiple Choice, Basic with user and AI
  note field, and Uworld Qbank end with `\n\n{{source}}`; Uworld Tests moves
  its existing source line to the end. Cloze and Image Occlusion append the
  source after the generated back in the renderer.
- **Answer-only render:** the appended source is stripped for typed-answer
  comparison and the cards-table Answer column; blank sources leave no trailing
  whitespace.
- **Migration `0064_source_field_after_back`** adds the shared built-in fields
  at their definition ordinals (shifting later fields down), rewrites the
  shared template renders, and bumps the schema to **62** (ADR 0213). User-owned
  copies are untouched; the downgrade restores the added fields, ordinals, and
  template text.
- **Tests:** `test_migration_0064` covers field placement, shared template
  updates, user-copy preservation, and downgrade. Content, sessions, transfer,
  maintenance, and the card-types E2E expectation are updated.

## Not in this slice

- No automatic update of a materialized user copy's saved template; the owner's
  existing Basic copy keeps its old back until edited or restored.
- No change to positional note-type conversion (ADR 0047) or to the source
  fill logic of `.fszc` import.
- No frontend UI change beyond the API-driven field list and template default.

## Verification

- `uv run ruff check .` and `uv run mypy src` pass.
- `tests/integration/test_migration_0064.py`, the migration chain, content,
  sessions, transfer, maintenance, and unit suites pass.
- Workbench typecheck/tests/build and the documentation test are run with the
  final gate.
