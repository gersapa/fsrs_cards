---
title: "Deck archive (.fszd) and split sets"
summary: "A scoped section archive for a deck subtree or note set, with full/fresh modes, media, auto/restore/merge import, and independent split parts."
status: "Delivered"
date: "2026-11-18"
adrs: "0155"
schema: "45"
---

# Deck archive (.fszd) and split sets

## Objective

Let a learner move one deck or deck subtree between libraries without exporting the whole
collection, while keeping the full section-archive fidelity, media bytes, and review history
when desired. Large archives follow the same independent-part policy already used by
specialized `.fszc` containers.

## Requirement IDs / ADRs

REQ-TRANSFER-001; ADR 0155. Amends ADRs 0011, 0055, 0125, 0132, 0151, and 0153.

## In scope

- `.fszd` manifest `kind: "deck" | "notes"` and `scope`.
- Scoped section filtering for every full and fresh archive section, including the
  dependency closure and cross-section history rules.
- Active-only notes/cards/decks; ancestors and empty subdecks in a deck scope.
- Full and fresh modes; include/exclude referenced media; media descriptions and tags.
- Export, inspect, import, progress, and cancel routes; client methods.
- Deck archive export and import blocks in the Transfer panel, including multi-file and
  `.fszd-set.json` selection, combined preview, per-part import, and aggregate report.
- Stdlib splitter `scripts/split_fszd.py` producing independent `fsNN.fszd` parts and
  `<base>.fszd-set.json`.
- ADR, help, architecture, product brief, roadmap, generated docs, and tests.

## Out of scope

- Whole-collection `.fsz` splitting. It remains a documented TODO.
- Recycle Bin content in `.fszd`: only active content travels.
- A server-side splitting endpoint.
- Encryption or backup semantics.

## Acceptance criteria

- A deck subtree exports notes from the deck and its descendants, its ancestors and empty
  subdecks, referenced note types/presets/tags, and referenced media, while excluding notes
  from other decks.
- Restoring a full `.fszd` into an empty library preserves the deck tree, notes, cards, and
  media; merging adds content without duplicating media.
- A fresh `.fszd` drops review logs and resets card state while keeping notes, note types,
  decks, tags, and media references.
- Inspect reports `format: "fszd"`, `kind`, and `scope`; a `.fsz` cannot be imported through
  the `.fszd` route and vice versa.
- Split parts are each complete `.fszd` archives; the set manifest validates the part names,
  sizes, and checksums; the Transfer panel imports the set in manifest order and keeps
  successful parts when another fails.
- The whole-collection `.fsz` routes and formats are unchanged.

## Verification

- Backend scoped suites: `tests/integration/transfer/test_fszd_round_trip.py` (2 tests) and
  `tests/integration/transfer/test_fszd_splitter.py` (2 tests).
- Frontend: `pnpm ci:frontend` passed with 51 client tests and 915 workbench tests, both
  typechecks, and the Vite build; `e2e/transfer-fszd.spec.ts` passed 1/1 in Chromium.
- OpenAPI export and client generation produced the deck archive routes; the snapshot test
  passes.
- Documentation generator/check and the documentation test pass.
- `pnpm ci:backend` full suite: 1078 passed, 7 skipped; ruff and mypy clean.

## Status

Delivered.

## Outcome

- `archive.py` gained archive kinds and manifest `kind`/`scope`; old `.fsz` manifests default
  to `collection`.
- `archive_export.py` gained `ScopeSelection`, deck closure, note/card/deck/type/preset/tag/
  session/group/profile/presentation/plan/version/assistant scoping, and section filters.
  Media collection now also covers note options and presentation options.
- `service.py` and `api.py` added `.fszd` export/inspect/import, progress, cancel, and kind
  guards; the client and generated OpenAPI types match.
- `DeckArchiveExport.tsx` saves through the platform picker and streams the response;
  `DeckArchiveImport.tsx` handles single files, independent parts, and sets; `fszdSet.ts`
  validates and aggregates sets.
- `scripts/split_fszd.py` partitions at note boundaries, repeats shared tables, copies
  media, selects contained sessions/groups/plans/assistant batches, warns about cross-part
  rows, verifies each part, and writes the set manifest.
- No schema or migration change.

## Follow-up

- Apply the same split policy to whole-collection `.fsz` archives.
- Optionally offer a deck-row "Export deck archive" shortcut.
- Consider server-side splitting if desktop exports regularly exceed one part.
