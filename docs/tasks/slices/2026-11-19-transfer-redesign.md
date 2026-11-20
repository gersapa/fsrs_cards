---
title: "Import/export redesign"
summary: "Deliver the unified Import/Export surface, shared positional CSV engine, import reports, notes/cards table exports, UWorld .fszc v2 with app export, and partNN atomic split sets."
status: "Delivered"
date: "2026-11-19"
adrs: "0156, 0157"
schema: "45"
---

# Import/export redesign

## Objective

Replace the format-first Transfer panel with one **Import** and one **Export** surface. Import
becomes file-first and auto-detecting; Export becomes format-first with one shared scope,
format-specific options, a live summary, and a result banner. The redesign also replaces the
single-note-type CSV mapping with a shared positional engine, adds an in-memory import report
registry with a full log and Show in Browser, adds notes/cards table exports, moves `.fszc` to
version 2 with an embedded note type and app export, and replaces sidecar split sets with
`partNN` archives and atomic staged import.

ADRs [0156](../../decisions/0156-unified-transfer-surface.md) and
[0157](../../decisions/0157-uworld-v2-and-split-sets.md) are the contract. No schema or migration
change was required: main schema 45 and media companion schema 6 stay current.

## Delivered slices

| Slice | Commit | Delivered |
|---|---|---|
| 0 | `466b72e` | Baseline verification, ADRs 0156/0157, foundation record |
| 1 | `f6ffcce` | Shared positional CSV engine, per-row note type/deck, single transaction, detail rows |
| 2 | `971ec4e` | Bounded import report registry, report/log routes, unified file inspect |
| 3 | `96f4ccb` | Notes-table and cards-table exports and summaries |
| 4 | `8a53519` | Archive update conditions, safe note-type copy, learning-progress toggle, presets |
| 5 | `2d510f6` | UWorld `.fszc` v2 import, embedded note type, GUID/question_id, source fill |
| 6 | `1f558e2` | UWorld `.fszc` v2 export with media rewrite and summary |
| 7 | `6317ba6` | `partNN` split sets with in-archive set blocks and staged atomic import |
| 8 | `53db01a` | Platform binary save and split-set folder/sibling resolution |
| 9 | `d0c260b` | Two-tab workbench shell and file-first Import surface |
| 10 | `909f2f7` | Five-format Export surface, shared scope, options, summary, save/result |
| 11 | `2f947c7` | Unified report, Show in Browser, export intents, dead-code removal, E2E rewrite |
| 12 | this commit | Documentation, slice record, roadmap, ownership, release verification |

## In scope

- One Import surface for CSV/TSV, Library JSON (API-only), `.fsz`, `.fszd`, `.fszc`, and split
  sets, with manifest-authoritative detection and mismatch confirmation.
- One shared positional CSV mapping with six special columns, per-row note type and deck, tag
  separators, HTML detection, Update/Preserve/Duplicate, and a one-transaction mode.
- A bounded, user-scoped import report registry with exact groups, 200 detail rows per group,
  a full CSV log, saved report reads, and Show in Browser.
- Notes-table and cards-table exports with the documented directives and scopes.
- `.fszc` version 2 with `qbank_id`/`year`, an embedded `note_type.json`, required UUID
  `guid` and non-empty `question_id`, qbank/year tags, deck path, source fill, and app export.
- `partNN` split sets for `.fszc` and `.fszd` with an in-archive set block, no sidecar, and
  atomic staged import.
- One Export surface with five formats, one shared scope control, live summaries, platform
  save, progress/cancel, and a result banner.
- Workbench intents so Browser, Note Editor, and deck actions open the panel with a scope.
- Rewritten Playwright transfer specs and targeted Vitest coverage.

## Out of scope

- Anki `.apkg`/`.colpkg`, Mnemosyne `.db`, and legacy Anki package formats.
- UI-driven split export; splitting stays in `scripts/`.
- Deck settings inside `.fszc`.
- Automatic qbank duplicate matching using `qbank_id` + `year` + `question_id`.
- Whole-collection `.fsz` splitting.
- Read/migration support for old v1 containers and old sidecar sets.
- Full merge of learning progress into existing notes.
- In-place note-type schema replacement.
- Deck-kind conflict handling until a deck-kind model exists.

## Acceptance criteria

- Import detects CSV/TSV, archives, containers, and split sets from content; a mismatch warns
  and requires confirmation; unsupported files stop before writing.
- One shared CSV mapping handles mixed note types and decks, with exact New/Updated/Skipped/
  Failed reporting and a full downloadable log.
- Export offers the five formats over one shared scope, with a live summary and one save path.
- `.fszc` v2 round-trips through the app exporter and importer, including media, tags, source,
  and the embedded note type.
- Split sets validate part tables and import atomically; a failed part or cancel writes no rows.
- The workbench gates, transfer E2E specs, OpenAPI/client checks, and documentation checks pass.

## Verification

- `cd apps/api && uv run ruff check . && uv run mypy src`.
- `cd apps/api && uv run pytest tests/unit/import_export tests/integration/transfer tests/integration/content -q`.
- `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`.
- `pnpm ci:frontend`.
- `cd apps/workbench && pnpm exec playwright test e2e/transfer.spec.ts e2e/transfer-fsz.spec.ts e2e/transfer-fszd.spec.ts e2e/transfer-fszc.spec.ts e2e/transfer-fszc-set.spec.ts e2e/transfer-report.spec.ts e2e/import-review.spec.ts`.
- `pnpm docs:generate && pnpm docs:check`.
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/test_openapi_snapshot.py -q`.
- `pnpm desktop:check` (the save path changed; the full desktop save/cancel drill remains a
  manual release step when packaging).

## Outcome

- The Transfer panel is one surface over the existing services rather than five parallel flows.
- Mixed-note-type CSV is a first-class interchange; the UI no longer needs per-type mapping.
- Library JSON is API-only; Notes JSON and the UI CSV/JSON blocks are gone.
- `.fszc` is self-describing and can import into a library without the UWorld note type.
- One split policy covers `.fszc` and `.fszd`, with the set table verified inside `part01`.
- Workbench intents retarget an already-open panel for both import and export.
- OpenAPI, generated client, help, architecture, tests, and this record changed. No schema or
  migration change.

## Follow-up (2026-11-19)

Importing a notes table or deck archive into a different profile exposed two issues. The
note-type column carried local keys, and an unknown type aborted the whole request with a
generic message; the "Importing CSV…" status also stayed visible after the failure. The notes
table now writes the type's display name, import resolves a key, name, or an `(imported)`
copy, an unknown type is reported as a failed row while the other rows import, and the status
clears on failure. A supplied GUID that exists under a definition-compatible note type now
updates that note under its own type instead of reporting a cross-type conflict; the type
never changes. Deck transfers still prefer `.fszd` because it carries the note-type
definitions themselves.

The file-first Import surface also gained two small-file conveniences. The first non-blank
row is treated as column names only when enough cells look like field or table labels, so a
leading blank line or a question-like first row imports as data (the toggle remains
overridable). With no file selected, Ctrl+V (Cmd+V) pastes TSV/CSV text through the same
inspect and import path; paste is ignored while a file is selected, and editable targets keep
their normal paste. Old notes tables whose note-type cells are generated local keys now
resolve by the key's base or normalized display name, including an `(imported)` copy, so a
pre-fix export can still import into a profile that has the built-in or imported type.

## Follow-up (2026-11-20)

The CSV field mapping was redesigned. The draggable column chips and drop targets are gone;
the panel now has **Special columns** and **Fields** selector lists, option labels read
`3. front` with a header and `Column 3` without one, and the fields list keeps ten rows
visible before scrolling. The right column shows the resolved type's real field names when
every row resolves to one type and `Field 1…N` when the file carries several; a mapped
note-type column alone no longer means "mixed". CSV inspect now returns low-cardinality
column profiles (up to 31 values with counts and sample rows) so the preview can group rows
by type without a second upload. The preview shares ten rows across the types, gives every
type one row past ten, caps at 30 types with a notice, shows mapped targets only, and scrolls
horizontally and vertically. The suggestion extends field mappings instead of trimming them
when the first render's label count is smaller, so a 21-field type maps every positional
column.

The `.fszc` embedded note type now matches by definition rather than display name: an earlier
`Name (imported)` copy with identical fields, templates, and options is reused instead of
creating another suffix copy. The panel's note-type resolution mirrors the importer (key,
name, `(imported)` copy, old generated-key base) so the preview labels and widths agree with
the rows that will import.

The follow-up gates: `pnpm ci:backend` (ruff and mypy clean; 1,118 passed, 7 skipped),
`pnpm ci:frontend` (52 client tests, 966 workbench tests, typecheck, and build), the transfer
E2E set (18 passed), and the documentation and OpenAPI checks.

## Evidence

- `pnpm ci:backend`: ruff and mypy clean; 1,110 passed, 7 skipped.
- `pnpm ci:frontend`: 52 client tests, 954 workbench tests, typecheck and production build
  passed.
- Playwright transfer and adjacent specs: 20 passed (`transfer`, `transfer-fsz`,
  `transfer-fszd`, `transfer-fszc`, `transfer-fszc-set`, `transfer-report`, `import-review`,
  `notes-authoring`, `browse-search`).
- OpenAPI export and generated client regeneration produced no diff.
- `pnpm docs:generate`, `pnpm docs:check`, the documentation test, and the OpenAPI snapshot
  test passed.
- `pnpm desktop:check` passed. The packaged desktop save/cancel drill remains part of the
  release environment verification, not this slice.
