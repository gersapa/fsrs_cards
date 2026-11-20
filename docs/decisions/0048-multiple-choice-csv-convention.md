---
title: "0048 — Multiple Choice CSV column convention"
summary: "Field-based Multiple Choice (ADR 0046) exposes one note field per choice, so CSV import can map choices like ordinary fields instead of the legacy per-column…"
status: "Accepted"
date: "2026-11-03"
---

# 0048 — Multiple Choice CSV column convention

- **Status:** Accepted
- **Date:** 2026-11-03
- **Amended:** 2026-11-19 — mixed positional CSV and notes/cards table exports are defined by ADR 0156; the authoring prefix convention remains.
- **Amended:** 2026-11-03 — choice cells export `a) text` and import accepts `a)` as well
  as the legacy `a.`/`b)` prefixes; the correct column is unchanged. See ADR 0050.
- **Amended:** 2026-11-03 — import is no longer additive by default and columns are positional
  indices; see ADR 0052. The Multiple Choice cell convention is unchanged.
- **Supersedes:** the de facto “option columns are HTTP-only” limitation in ADR 0011's
  implementation notes.

## Context

Field-based Multiple Choice (ADR 0046) exposes one note field per choice, so CSV import can
map choices like ordinary fields instead of the legacy per-column `is_correct` flags. The
format must be readable when a person opens the file and unambiguous enough to report a
mis-shifted row.

## Decision

- One column per choice, mapped to `choice_1` … `choice_8`. The question maps to `front`.
- A choice cell begins with its slot letter and a separator: `a. Paris`, `b. London`,
  `c) Berlin`. The letter is decorative but validated: `choice_2` must begin `b.`/`b)`. The
  CSV layer requires the prefix; the stored and rendered field contains only the text
  (`Paris`).
- A separate correct column maps to `correct`:
  - `(c)` for the single-answer type.
  - `(b)(c)` for a type whose **Accepts multiple correct answers** setting is enabled.
- `choice_1` and `choice_2` must be non-empty; choices 3–8 may be empty.
- Row errors are reported with the row number for a missing/mismatched prefix, an empty or
  invalid correct column, a correct letter pointing at an empty slot, duplicate choice text,
  more than one correct letter on a single-answer type, or fewer than the two required
  choices.
- CSV export writes `a. text` in each choice column and `(c)`/`(b)(c)` in the correct column,
  so an export can be re-imported. Legacy custom MC types still use the old
  `option_columns` HTTP API; the editor does not send it.
- The Transfer panel labels the choice fields (“Choice A (choice_1)”) and the correct column
  (“Correct answer — e.g. (c) or (b)(c)”), and carries a `?` help icon with a short status
  hint and `docs/help/transfer.md`.

## Consequences

- CSV import of the built-in MC type no longer needs option columns; the old path remains for
  pre-0046 custom types and JSON imports.
- The exported MC file is lossless for the fields; option IDs and scheduling state remain a
  JSON/SQLite concern.
- The earlier additive behavior is now the explicit **Duplicate** mode; the default **Update**
  mode matches by GUID or first field and is idempotent for unchanged content (ADR 0052).
