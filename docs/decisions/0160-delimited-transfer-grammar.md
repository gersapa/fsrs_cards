---
title: "0160 — Tab/Pipe field separators and quoted comma tag lists"
summary: "Restrict delimited transfer fields to Tab or Pipe, make comma the only tag separator, and quote commas inside tag names with a shared backend/frontend codec."
status: "Accepted"
date: "2026-11-20"
---

# 0160 — Tab/Pipe field separators and quoted comma tag lists

- **Status:** Accepted
- **Date:** 2026-11-20
- **Amends:** 0052 (CSV import delimiters), 0153 (Q&A delimited import/export and its
  semicolon tag cell), 0156 (unified transfer surface).
- **Related:** 0011 (import/export scope), 0054 (CSV export), 0055 (scoped export levels),
  0136 (long nested tags), 0141 (generated documentation).

## Context

The delimited transfer surface accepted six field separators — Tab, Comma, Semicolon, Pipe,
Colon, and Space — and offered Semicolon or Whitespace as the tag separator. Commas and
semicolons therefore meant both "next column" and "next tag", so a cell could be split at the
wrong layer depending on the mapping. Tag lists also needed a separator that is fast to type:
space cannot carry tags that contain spaces, and semicolon is slower than comma.

The workbench's tag inputs — NoteEditor, Fast Add, media tags, tag suggestions, and the Browse
tag dialogs — already treated comma as the tag separator. The transfer surface was the only
place that disagreed. Commas inside tag names were not forbidden; they simply could not be
typed through those inputs.

The application is pre-release and its data is test data, so no legacy compatibility or
migration is required.

## Decision

- **Field separator is Tab or Pipe only**, for import, the notes and cards tables, and the
  legacy `/v1/export/csv` route. Comma, Semicolon, Colon, and Space are rejected. Import
  still guesses, but only between Tab and Pipe; when neither is found it reads the file as
  Tab and warns, including a hint that comma/semicolon/colon separators are no longer
  supported.
- **Tag separator is comma only**, fixed. The tag-separator control is removed from Import,
  Export, and Settings, and `tag_separator` is removed from the import and table requests.
- **Tag names may contain commas.** A tag-list cell is a comma-separated list in which a tag
  that contains a comma, double quote, or line break is written with RFC-4180-style double
  quotes and doubled internal quotes (for example `cardio, "high yield, boards"`). The same
  grammar is implemented once on the backend
  (`modules/import_export/tag_list.py`) and once on the frontend
  (`apps/workbench/src/tags/tagList.ts`), and every UI tag input uses the frontend codec so a
  comma tag survives load → edit → save.
- **Nesting stays `::`.** The grammar never interprets it.
- **Header block:** `#separator` accepts Tab or Pipe; the `#tag separator` directive is no
  longer written and is ignored with a warning; `#tags:` is parsed with the comma codec.
- **Guessing fallback:** no Tab or Pipe candidate resolves to Tab with an explicit warning,
  never a silent one-column import.
- **Export media and names:** Tab writes `.tsv` and `text/tab-separated-values`; Pipe writes
  `.txt` and `text/plain`, because a Pipe file is not CSV.
- **JSON containers are unchanged.** `.fsz`, `.fszd`, `.fszc`, `.fsznt`, and library JSON
  carry tags as JSON arrays, not delimited strings. The semicolon-string tag fallbacks in the
  archive importers are removed.
- **The import-report log remains a separate comma CSV.** It is a diagnostic artifact, not the
  transfer grammar.

## Consequences

- A comma-, semicolon-, colon-, or space-delimited foreign file no longer imports as a table;
  it previews as one column with a conversion warning. This is the deliberate cost of one
  unambiguous grammar; Anki text files should be exported with Tab.
- A tag containing a comma is quoted in delimited files. The quotation is a sub-format inside
  the outer field, so an app-generated file round-trips exactly; a hand-edited cell that starts
  with a bare `"foo,bar"` loses one quoting layer, and app-written files are authoritative.
- Tag input now accepts quoted tags, so API-, archive-, and import-created comma tags are
  editable instead of being split on the next save.
- OpenAPI, the generated client, help, architecture, product, testing, and the slice record
  move with this decision. No database migration or schema-version change is required.
