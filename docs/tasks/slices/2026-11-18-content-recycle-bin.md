---
title: "Cards and notes Recycle Bin"
summary: "Add a separate Recycle Bin panel for deleted notes and cards, batch restore, and user-confirmed permanent delete that erases review history (schema 45)."
status: "Delivered"
date: "2026-11-18"
adrs: "0152"
schema: "45"
---

# Cards and notes Recycle Bin

## Objective

Give soft-deleted notes and card bindings a visible lifecycle: list them in a
separate Recycle Bin panel, restore them, and permanently purge them — including
their review history — when the user explicitly chooses to.

## Requirement IDs / ADRs

REQ-CONTENT-006; ADR 0152. Amends ADRs 0004, 0005, 0033, 0034, 0081, 0124, and
0151.

## In scope

- Migration `0047_content_recycle_bin` (schema 45): `deleted_reason` and
  `deletion_batch_id` on `notes` and `card_definitions`, plus
  `(user_id, deleted_at)` indexes.
- User deletions set `deleted_reason=user` and one batch id; template removal,
  automatic reconciliation, and assistant undo stay out of the bin.
- `delete_card_definition` now bins the note when it removes the last card.
- New `recycle_bin` module and `/v1/recycle-bin` list/restore/purge/empty
  endpoints, with blocked and missing results.
- A separate Recycle Bin activity and panel with All/Notes/Cards counts, search,
  selection, restore, permanent delete, and empty.
- In-panel Browse delete confirmation and updated notes/review copy.
- Library JSON, full `.fsz` archive, OpenAPI/client, help, and architecture docs.
- Tests: backend integration and migration, client contract, workbench model,
  and Playwright.

## Out of scope

- Automatic expiry or background cleanup.
- Restoring a deleted deck or card type from the bin.
- Undoing a permanent purge.
- Deck, note-type, or media bins.
- Sync tombstones beyond the new deletion metadata.

## Acceptance criteria

- Deleting a note or card moves it to the bin and hides it from Browse, queues,
  search, and statistics.
- The bin lists user deletions only, with kind counts, search, and paging.
- Restoring a note brings back its batch cards; a card deleted earlier stays.
- Restoring is blocked with a clear reason when the deck, template, or parent
  note is gone.
- Permanent delete removes the content, FSRS card, and all review history in one
  transaction; the confirmation states this.
- Empty removes every user-deleted entry without touching system deletions.
- Legacy and system deletions never appear in the bin.
- Cross-user ids report missing and never leak or mutate another user's rows.
- The scoped backend, contract, workbench, E2E, and documentation checks pass;
  every backend test directory passes in scoped runs.

## Verification

- Backend: `uv run ruff check .`, `uv run mypy src`, scoped pytest suites, and the
  migration round-trip.
- Contract: `pnpm openapi:export`, `pnpm client:generate`, typecheck, and tests.
- Workbench: typecheck, Vitest, build, and the `recycle-bin` Playwright spec.
- Documentation: `pnpm docs:generate`, `pnpm docs:check`, and the architecture
  documentation/ownership tests.

## Status

Delivered in the working tree on 2026-11-18.

## Verification evidence

- `uv run ruff check .` and `uv run mypy src`: passed.
- `tests/integration/recycle_bin`: 11 passed; `test_migration_0047` and
  `test_migrations`: 4 passed; architecture + OpenAPI snapshot: passed.
- Content integration: 151 passed; sessions: 87 passed; transfer: 56 passed;
  maintenance: 23 passed.
- Every remaining backend test directory also passed in scoped runs: unit tests;
  assistant, fsrs_store, identity, profiles, statistics, and simulation; media,
  planning, retrieval, desktop entry, auth, local token, and local profile; the
  historical migration suite; and the review-log benchmark. The single-process
  full `ci:backend` run was stopped after 46% with no failures because it was
  still running after more than 20 minutes; the same tests pass in the scoped
  runs above.
- Workbench Vitest: 904 passed; typecheck and build passed.
- `pnpm ci:frontend` passed: client typecheck/tests, workbench typecheck,
  Vitest, and build.
- Playwright: `recycle-bin.spec.ts` 3/3 and `browse-interaction.spec.ts` 25/25
  passed.
- `pnpm docs:generate` / `docs:check` and the documentation and ownership tests
  passed.

## Outcome

The Recycle Bin is a first-class activity backed by a `recycle_bin` module. The
permanent path is the single documented append-only review-log exception and is
kept in one FK-safe transaction. The schema is 45.

## Follow-up

- Add a deck-restore or move-to-deck path for blocked notes.
- Consider a retention option if users ask for automatic cleanup; the current
  decision is explicitly no auto-expiry.
- Harden in-session review preflight to re-check `deleted_at` independently of
  session reconciliation.
