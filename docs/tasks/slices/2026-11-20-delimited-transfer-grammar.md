---
title: "Tab/Pipe delimited transfer grammar"
summary: "Restrict delimited fields to Tab or Pipe, make comma the tag separator with quoting, share the tag codec across the UI, and remove the tag-separator option."
status: "Delivered"
date: "2026-11-20"
adrs: "0160"
schema: "45"
---

# Tab/Pipe delimited transfer grammar

## Objective

Give the delimited import/export surface one unambiguous grammar: fields use Tab or Pipe
only, tags always use commas, and a comma inside a tag is preserved with CSV-style quoting.
The same tag codec runs in every workbench tag input so API-, archive-, and import-created
comma tags survive load, edit, and save.

## Requirement IDs / ADRs

ADR 0160. Amends ADR 0052 (CSV import delimiters), 0153 (Q&A delimited import/export and its
semicolon tag cell), and 0156 (unified transfer surface). Related: 0011, 0054, 0055, 0136,
0141.

## In scope

- Backend tag-list codec (`modules/import_export/tag_list.py`): comma boundaries, RFC-4180
  quoting with doubled quotes, whitespace trimming, lenient unterminated quotes.
- Backend field separators restricted to `\t` and `|` in parsing, guessing, schemas,
  services, table exports, and the legacy `/v1/export/csv` route.
- Remove `tag_separator` from the import/table requests and the `#tag separator` header;
  parse `#tags:` with the comma codec.
- Export names and media types: Tab → `.tsv`/`text/tab-separated-values`; Pipe →
  `.txt`/`text/plain`.
- Frontend tag-list codec (`src/tags/tagList.ts`) and migration of NoteEditor, Fast Add,
  media tags, tag suggestions, Browse tag dialogs, and transfer tag-all/tag-updated fields.
- Workbench delimiter options, defaults, model builders, settings, and the removed
  tag-separator controls.
- Regenerate OpenAPI and the generated client; update the hand-written client defaults.
- Backend unit/integration tests, workbench Vitest, and the transfer Playwright fixtures.

## Out of scope

- Changing JSON/container tag representations (`.fsz`, `.fszd`, `.fszc`, `.fsznt`, library
  JSON); they remain arrays.
- Changing the import-report diagnostic log, which remains a comma CSV.
- Changing the note-GUID list input, multiple-choice `correct_field` comma convention, or the
  `{{Tags}}` space-joined template rendering.
- Raising or changing tag size/count limits.
- Database migrations or schema-version changes.

## Acceptance criteria

- Import and every table export accept Tab and Pipe and reject comma, semicolon, colon, and
  space with `delimiter must be Tab or Pipe`.
- Guess chooses Tab or Pipe; with neither present the file reads as Tab and warns, including
  a conversion hint for comma/semicolon/colon-delimited files.
- A tags cell `a, "b,c", "say ""hi"""` imports as `a`, `b,c`, and `say "hi"`.
- Notes-table and legacy Q&A exports round-trip their tags with the same grammar.
- A comma tag created through the API appears quoted in the editor input and is not split on
  save.
- Tab exports are named `.tsv` with the tab MIME type; Pipe exports are `.txt` with
  `text/plain`.
- The tag-separator select and `tag_separator` request field are gone.
- Backend, client, workbench, targeted E2E, and documentation checks pass.

## Affected modules

- `apps/api/src/fsrs_cards_api/modules/import_export/` and
  `infrastructure/import_export/`.
- `apps/api/tests/unit/import_export/`, `tests/integration/transfer/`,
  `tests/integration/sessions/test_import_review.py`, and the OpenAPI snapshot.
- `apps/workbench/src/tags/`, `src/noteEditor/`, `src/shell/fastAdd/`,
  `src/panels/media/`, `src/tagSuggestions/`, `src/panels/browse/`,
  `src/panels/transfer/`, and `src/transfer/`.
- `packages/api-client` generated schema and hand-written client.
- ADR 0160, help, architecture, product, testing, roadmap, ownership, and delivered log.

## Verification

- `cd apps/api && uv run pytest tests/unit/import_export tests/integration/transfer tests/integration/sessions tests/test_openapi_snapshot.py -q`
- `pnpm ci:backend`
- `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
- `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
- `cd apps/workbench && pnpm exec playwright test e2e/transfer.spec.ts e2e/transfer-fszd.spec.ts e2e/transfer-report.spec.ts e2e/import-review.spec.ts`
- `pnpm docs:generate && pnpm docs:check`
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`

## Evidence

- Backend unit tests: `tests/unit/import_export` passed, including the new tag-list table and
  the Tab/Pipe parser cases.
- Backend integration: `tests/integration/transfer/test_transfer.py` and
  `tests/integration/sessions/test_import_review.py` passed.
- OpenAPI snapshot test passed after regeneration; `pnpm client:typecheck` and
  `pnpm client:test` (52 tests) passed.
- Workbench: `pnpm workbench:typecheck` passed; `pnpm workbench:test` passed 1,009 tests
  across 122 files.
- Targeted Playwright: 13 tests passed across the transfer and import-review specs.
- `pnpm ci:backend` passed 1,158 tests with 7 skipped; it includes the new tag-list,
  delimiter, and `tag:"high yield, boards"` search cases.
- `pnpm ci:frontend` passed typecheck, tests, and the production build (the existing
  large-chunk warning remains).
- Not run in this slice: the full E2E suite, desktop packaging/smoke, PostgreSQL, and
  external spreadsheet/Anki importers of Pipe `.txt` files. No migration or schema change.
