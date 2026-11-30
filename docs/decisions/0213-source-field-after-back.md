---
title: "0213 — Every built-in note type carries and shows source"
summary: "Schema 62 adds the optional source field to every built-in note type and renders it after a blank line at the end of the back; cloze and image occlusion append it to the generated back."
status: "Accepted"
date: "2026-11-29"
---

# 0213 — Every built-in note type carries and shows source

- **Status:** Accepted
- **Date:** 2026-11-29
- **Related:** ADR 0197 (template-driven back face), ADR 0208 (promoted built-in
  formats), ADR 0032 (materialized built-ins), ADR 0031 (field metadata).

## Context

The promoted Basic and Uworld formats carry an optional `source` field, but the
other built-ins do not, and the Basic back template never rendered it. The
owner wants one convention across every factory note type: a `source` field on
the type, and the source shown on the back after the answer, separated by a
blank line. This is presentation metadata, not part of the answer a learner
types or an export's Answer column.

## Decision

- **Every built-in has an optional text `source` field.** `basic`,
  `basic_user_ai_note`, `uworld_qbank`, and `uworld_tests` already had it;
  Basic + Reversed, Basic (optional reversed card), Basic (type in the answer),
  Cloze, Multiple Choice, and Image Occlusion gain it. The new field is empty
  on existing notes.
- **`source` sits immediately after `back` in the Basic family.** In Basic
  (optional reversed card) that puts `add_reverse` at ordinal 3. Positional
  note-type conversion therefore keeps the real source in `source` instead of
  copying `add_reverse` into it (ADR 0047's positional rule is unchanged).
- **Every stock back ends with the source.** Basic family, Multiple Choice,
  Basic with user and AI note field, and Uworld Qbank end their `answer` render
  with a blank line and `{{source}}`; Uworld Tests moves its existing source
  line to the end. The cloze and image-occlusion renderers append the source
  after the generated back, since those kinds build the answer in code.
- **The answer-only render drops the appended source.** Typed-answer comparison
  and the cards-table Answer column keep showing only the answer content; the
  source is presentation, and the raw field remains available to export and
  search. A blank source leaves no trailing blank lines.
- **Migration `0064_source_field_after_back`** adds the missing shared built-in
  fields at their definition ordinals (shifting later fields down), rewrites
  the shared built-in template renders, and bumps the schema to **62**. It
  never touches a `user_id`-owned copy. The downgrade removes the added fields,
  restores the shifted ordinals, and restores the previous template text,
  including Uworld Tests' original source position.

## Consequences

- New libraries seed the source field on every built-in; existing libraries
  receive the shared-row update on their next migration.
- A materialized or custom copy keeps its own fields and templates until the
  user edits or restores it. The owner's live Basic copy already has a `source`
  field; its saved back template does not gain the source token automatically.
- Uworld Qbank already shows source in its question header; its stock back now
  also ends with the source line.
- The source field is optional, so notes and imports that never use it are
  unaffected apart from the shared field list.
- `test_migration_0064` covers the field placement, template update,
  user-copy preservation, and downgrade; the content, sessions, and transfer
  suites cover the rendered answer and export paths.

## Verification

- `uv run ruff check .` and `uv run mypy src` pass.
- `test_migration_0064`, the migration chain, content, sessions, transfer, and
  maintenance suites pass.
- The workbench card-types E2E expectation is updated for the new Basic back.
