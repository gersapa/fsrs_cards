# Testing and Verification

- **Status:** Operational test map: layers, local gates, per-area expectations, and E2E
  notes. Governance remains the process authority; the canonical release sequence lives in
  `docs/tasks/slice-roadmap.md`.
- **Date:** 2026-11-04

## Layers and locations

- **Backend:** pytest under `apps/api/tests/`. `tests/` holds health, snapshot, and
  architecture checks; `tests/integration/` covers database and HTTP flows;
  `tests/unit/` covers pure logic. Database-backed tests build a temporary SQLite library by
  running Alembic; the gated PostgreSQL suite runs only when `TEST_POSTGRES_URL` points at a
  dedicated database.
- **Contract gate:** the `fsrs_core.testing.contracts.run_store_contract()` suite is the
  gate for the persistence adapter, alongside SQLite-specific concurrency and round-trip
  tests.
- **Architecture gates:** import boundaries (`tests/architecture/test_import_boundaries.py`)
  and documentation integrity (`tests/architecture/test_documentation.py`).
- **Frontend:** Vitest for layout, registry, events, commands, backend config, auth
  precedence, session storage, CSV headers, statistics visibility, scoped export helpers,
  shared selection/intent modules, and client token/backup plumbing.
- **End-to-end:** Playwright local-mode flows (`pnpm workbench:e2e`) and hosted
  register/login (`pnpm workbench:e2e:auth`).
- **Desktop:** `cargo check` / `cargo test`, `pnpm desktop:smoke`, and manual WebView2
  checks; `pnpm desktop:bundle` builds the unsigned installer.

## Local gates

```powershell
pnpm ci:backend     # ruff + mypy + pytest
pnpm ci:frontend    # client/workbench typecheck + tests + build
pnpm ci:postgres    # gated PostgreSQL suite; needs TEST_POSTGRES_URL
```

The full release sequence (migrations round-trip, desktop build/smoke/bundle, both E2E
suites, Rust tests) is in `docs/tasks/slice-roadmap.md`. Run it before declaring a slice
complete.

## Contract changes

Edit the API → `pnpm openapi:export` → `pnpm client:generate` → `pnpm client:typecheck` →
`pnpm client:test`. A backend test fails when the committed snapshot is stale. Never
hand-edit `packages/api-client/src/generated/schema.d.ts`.

## Per-area expectations

- **Identity:** password hashing and strength, fixed-window rate limiting, email
  normalization, register/login/me/logout, duplicate/weak/inactive/expired/revoked cases,
  rate-limit rollover, reset-password revocation, local-mode rejection, migration `0008`,
  and the gated PostgreSQL identity suite.
- **Backups and import:** WAL-inclusive online backups, integrity/schema, naming and
  listing, the 24-hour daily rule, retention, pre-migration failure aborts, maintenance
  API/auth, CSV-imported cards entering and completing a review, malformed CSV rows whose
  parsed column count differs from the header being reported and skipped, Notes JSON and
  Library JSON restore/merge, GUID and first-field matching, Update/Ignore/Duplicate, JSON
  schema-version validation, client backup methods, the import-review and Settings-backup
  Playwright specs, and Rust restore name/path/rollback helpers. Import is idempotent for
  unchanged content under Update.
- **Scoped export:** JSON by note GUID/ID, Browser search, exact deck, and deck plus
  subdecks (including an empty subdeck); scope metadata; dependency closure (note
  types/prefs, deck ancestors, presets/settings, cards/logs, groups/profiles/sessions);
  unknown or deleted notes (422); empty scopes; unchanged collection output; scoped JSON
  restore/merge; full and simple CSV (search, note IDs, note type, delimiter, raw Multiple
  Choice values, header-only no-match); and the client POST bodies.
- **Graphics statistics:** the report contract for every section and scope, deck/search
  filtering, all range parameters, Settings visibility storage, the six tab definitions and
  counts, every graph in its tab, range changes, Alt+Left/Right and drag-and-drop
  reordering, active-tab and per-tab order persistence, empty tabs, reload persistence,
  search narrowing, and Clear.
- **Sessions:** exact ordering keys, randomization seed replay, weighted apportionment with
  per-preset caps and redistribution, ahead horizon and DST boundaries, filtered selection,
  retention precedence and conflicts, allowances unchanged by ahead/filtered at the claim
  level, idempotent retry keeping the tag, the one-active-session race, and the migration
  round-trip with the partial unique index.
- **Time and timezone:** table tests are high risk. Cover IANA zones with DST, 30-minute
  DST, and non-hour offsets whenever scheduling code changes.

## E2E operations

- Install Chromium once:
  `pnpm --filter @fsrs-cards/workbench exec playwright install chromium`.
- The local E2E API uses a temporary `DATABASE_URL`/`LIBRARY_PATH` with
  `reuseExistingServer: false`, so it never writes a real library. Stop a running dev API
  first, or set `E2E_API_PORT` and `E2E_WEB_PORT` (for example `8010`/`5180`) to run
  alongside it; the Vite proxy follows the alternate API port.
- Playwright is pinned to one worker because the suite shares one local profile and
  library. The hosted auth suite uses its own temporary database.
- The packaged restore drill uses WebView2 debugging.

## Reporting

Report exactly what was tested and what remains unimplemented. The governance completion
report also records commands and outcomes, assumptions, decisions, documentation changes,
and the next task.
