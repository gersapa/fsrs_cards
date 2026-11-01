# Slice Roadmap and Handoff

- **Status:** All v1 slices (0–9) complete. PostgreSQL and bearer-token hosted mode are
  implemented; the PostgreSQL integration suite is gated by `TEST_POSTGRES_URL`.
- **Baseline:** no commit yet; `CLAUDE.md`, the scaffold, docs, and ADRs are in the working
  tree.
- **Verification at this baseline:** 159 backend tests (4 PostgreSQL tests skipped when
  `TEST_POSTGRES_URL` is unset), 6 api-client tests, 11 workbench tests, 10 Playwright tests;
  migration round-trip (`upgrade → downgrade base → upgrade`), `ruff`, `mypy`, `tsc`, Vite
  build, and `cargo check` pass.

## How to resume in a new session

Read, in this order:

1. `CLAUDE.md` — commands, boundaries, invariants.
2. This file — current slice and next steps.
3. `docs/architecture/` — overview, domain model, database, scheduling, workbench.
4. `docs/decisions/0001`–`0021` — accepted decisions; do not re-litigate them (0020 settles
   exam-vs-user priority as plan-first).
5. `git log --oneline` — what was actually delivered.

Then verify the baseline:

```powershell
cd apps/api
uv sync
uv run alembic upgrade head
uv run alembic downgrade base
uv run alembic upgrade head
uv run pytest
uv run ruff check .
uv run mypy src
cd ../..
pnpm install
pnpm client:typecheck
pnpm client:test
pnpm workbench:typecheck
pnpm workbench:test
pnpm workbench:build
pnpm desktop:check
```

Do not prompt only "build using PROJECT_BRIEF.md". The brief states requirements; it does
not describe what exists or which decisions are settled.

## What exists now (slice 9)

- **Backend:** migrations `0001`–`0007` (schema version 7); fsrs-core store; content and
  authoring; all session modes with daily accounting; reviews/statistics; multiple-choice
  presentation; Settings; exam planning/staleness; native JSON and CSV/TSV import/export;
  bearer-token auth; PostgreSQL support.
- **Hosting:** `AUTH_MODE=local|bearer`, hashed `api_tokens`, user/token scripts, cross-user
  isolation, CORS configuration, optional JSON logging, PostgreSQL daily-slot row locks, and
  a gated PostgreSQL suite (store contract, concurrency, schema, auth).
- **Deployment:** prepared-context Docker image, compose with PostgreSQL, migration
  entrypoint, health check, `.env.example`, and a hosted runbook.
- **Contracts/UI:** the complete workbench covers authoring, sessions, review, MC shuffling,
  weighted/ahead/filtered modes, statistics, plans, settings, and import/export.
- **Desktop:** thin Tauri 2 shell; `cargo check` passes; no packaging.

### Earlier slices (summary)

Slice 0 scaffold; slice 1 SQLite fsrs-core store; slice 2 content/authoring; slice 3 normal
sessions/reviews; slice 4 multiple-choice presentation and Settings; slice 5 weighted review;
slice 6 ahead/filtered review; slice 7 exam planning; slice 8 import/export.

### Slice status

| # | Slice | Status |
|---|---|---|
| 0 | Scaffold: monorepo, health, SQLite, shell, contracts, docs | Complete |
| 1 | SQLite fsrs-core store + `run_store_contract` | Complete |
| 2 | Content model, note types, authoring, decks/presets, priorities, groups, weights | Complete |
| 3 | Normal session queue and review flow | Complete |
| 4 | Multiple-choice presentation and Settings | Complete |
| 5 | Weighted review | Complete |
| 6 | Ahead, filtered review, weighted ahead fill | Complete |
| 7 | Exam planning and staleness | Complete |
| 8 | CSV/TSV and native JSON import/export | Complete |
| 9 | PostgreSQL, bearer auth, deployment | Complete |

## v1 complete — verification and handoff

Final verification sequence (from a clean checkout with the sibling repositories present):

```powershell
cd apps/api
uv sync
uv run alembic upgrade head
uv run alembic downgrade base
uv run alembic upgrade head
uv run pytest
uv run ruff check .
uv run mypy src
cd ../..
pnpm install
pnpm client:typecheck
pnpm client:test
pnpm workbench:typecheck
pnpm workbench:test
pnpm workbench:build
pnpm desktop:check
pnpm workbench:e2e
```

Optional PostgreSQL suite (dedicated database; it drops/recreates the schema):

```powershell
$env:TEST_POSTGRES_URL = "postgresql+psycopg://user:pass@127.0.0.1:5432/fsrs_cards_test"
cd apps/api
uv sync --extra postgres
uv run pytest tests/integration/postgres
```

Hosted deployment: stage the build context, configure `deploy/.env`, and run compose (see
`deploy/README.md`).

Known limits at handoff:

- Token registration/expiry, password/OAuth login, import/export of planning history, and
  packaging the desktop installer remain future product work.
- No commit has been created; the working tree is the deliverable.

### Post-handoff verification (2026-10-31)

The previously blocked hosted checks were executed locally with Docker Desktop running:

- PostgreSQL 16: all 4 gated tests in `tests/integration/postgres` pass (store contract,
  concurrent daily-slot claims, schema version/tables, bearer auth).
- Docker Compose: `scripts/prepare_deploy_context.py` stages the context, the image builds,
  the entrypoint applies migrations `0001`–`0007`, `/health` returns 200, unauthenticated
  `/v1/decks` returns 401, and a bearer-authenticated `/v1/decks` and `/v1/settings` return
  200. `library_meta.schema_version` is 7 in PostgreSQL.
- Fixed while verifying: the staging script now excludes `.git` (it previously copied both
  sibling repositories' Git metadata into the Docker context) and removes read-only files
  on Windows; the Dockerfile installed `exam_revision` while the staged directory is
  `exam-revision`.

The SQLite baseline remains 159 backend tests (4 PostgreSQL tests skipped without
`TEST_POSTGRES_URL`), plus the frontend suites listed above.

## Deferred to later slices

- None from the v1 roadmap after slice 9; later work is product-driven.

## Open decisions

- **Priority-weighted random curve** — pin before adding the priority-weighted randomization
  mode (off/within-band/exploration are implemented).
- Percentile tie handling and the reference-scope selector.
- Session history UI and optional session names.
- How multiple library files keep distinct library IDs (the local profile is created lazily).
- Presentation-row retention for multiple choice.
- PyInstaller sidecar vs bundled Python for the desktop installer.
- Purge strategy for soft-deleted content and its review history.
- Menu bar and full keyboard map once File/Edit/View actions exist.
- Hosted identity: registration/password or OAuth login and token expiry (v1 uses
  management-issued bearer tokens only).

## Guardrails

- Never modify `fsrs-core`, `exam_revision`, or `learning-app`.
- Never reimplement FSRS math or planning logic.
- Never fabricate reviews or plan writes into card state.
- Desired retention is the only retention field; card-level always wins.
- Priority and session ordering never mutate FSRS state or due dates.
- Do not use `QueueService` for session counts; use the app’s `SessionQueueService`.
- Ahead/filtered logs are real logs, excluded from daily allowances at the claim level,
  and tagged via `review_session_items`.
- Randomization changes order only; it never changes the selected set or plan coverage.
- Every row is user-scoped; no cross-user queries.
- Portable SQLAlchemy types and UTC storage only.
- One bounded slice at a time, tests with code, docs updated when contracts change.
