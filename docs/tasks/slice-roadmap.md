# Slice Roadmap and Handoff

- **Status:** All v1 slices (0–9) and the desktop packaging slice (10) complete. PostgreSQL,
  bearer-token hosting, and an unsigned Windows installer are implemented; the PostgreSQL
  integration suite is gated by `TEST_POSTGRES_URL`.
- **Baseline:** initial commit `6530202`; the desktop packaging changes are in the working
  tree.
- **Verification at this baseline (2026-10-31):** 164 backend tests passed, 4 PostgreSQL
  tests skipped without `TEST_POSTGRES_URL`; 8 api-client tests, 14 workbench tests,
  10 Playwright tests, and 3 Rust unit tests pass. Migration round-trip
  (`upgrade → downgrade base → upgrade`), `ruff`, `mypy`, `tsc`, Vite build, `cargo check`,
  the frozen sidecar smoke test, and an NSIS installer build/install/launch were verified.

## How to resume in a new session

Read, in this order:

1. `CLAUDE.md` — commands, boundaries, invariants.
2. This file — current slice and next steps.
3. `docs/architecture/` — overview, domain model, database, scheduling, workbench.
4. `docs/decisions/0001`–`0022` — accepted decisions; do not re-litigate them (0020 settles
   exam-vs-user priority as plan-first; 0022 settles desktop packaging).
5. `git log --oneline` — what was actually delivered.

Then verify the baseline:

```powershell
cd apps/api
uv sync
uv run alembic upgrade head
# Use a temporary DATABASE_URL for the downgrade if the dev library matters.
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
pnpm desktop:backend:build
pnpm desktop:smoke
```

Do not prompt only "build using PROJECT_BRIEF.md". The brief states requirements; it does
not describe what exists or which decisions are settled.

## What exists now (slice 10)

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
- **Desktop:** thin Tauri 2 shell with a bundled PyInstaller one-dir backend, Rust-side
  process lifecycle and single-instance guard, dynamic loopback transport, a per-launch
  bearer token, migrate-on-start into the local app-data library, and an unsigned per-user
  NSIS installer. `pnpm desktop:smoke` gates the frozen backend.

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
| 10 | Desktop sidecar and Windows installer | Complete |

### Slice 10 (summary)

ADR 0022 resolves ADR 0010's deferred packaging:

- **Backend:** `app_factory` separated from `main`; `fsrs_cards_api.desktop` migrates the
  library in-process, refuses a newer schema, binds an ephemeral loopback socket, announces
  readiness on stdout, exits on stdin EOF, and checkpoints WAL. A configured
  `FSRS_API_TOKEN` guards local-mode business endpoints.
- **Packaging:** a PyInstaller one-dir spec and `scripts/build_desktop_backend.py` produce
  the backend under `apps/desktop/src-tauri/backend-dist`; `scripts/smoke_desktop_backend.py`
  verifies readiness, auth, schema, and shutdown. The Tauri bundle ships the directory as a
  resource and builds an unsigned per-user NSIS installer.
- **Shell:** Rust launches and supervises the sidecar (stdout handshake, log draining,
  stdin EOF, kill on exit), registers single-instance, and exposes `backend_info` /
  `backend_restart`. The workbench resolves the dynamic base URL plus token asynchronously,
  shows a boot screen, and injects the bearer header through the API client.
- **Data:** `%LOCALAPPDATA%\app.fsrscards.workbench\library\library.sqlite`, logs under
  `logs/api.log`, migrated on first launch.

Verified: frozen backend smoke (schema 7, `/health`, 401/200 token), 21.2 MiB installer
built, installed per-user, launched twice (migration then fast start), single-instance
focus, graceful and forced shutdown of the sidecar, WAL checkpoint on normal exit, and
uninstall. Remaining manual check: visual/DevTools inspection inside WebView2, which cannot
be automated here.

## v1 and desktop packaging complete — verification and handoff

Final verification sequence (from a clean checkout with the sibling repositories present):

```powershell
cd apps/api
uv sync
uv sync --group build
uv run alembic upgrade head
# Use a temporary DATABASE_URL for the downgrade if the dev library matters.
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
pnpm desktop:backend:build
pnpm desktop:smoke
pnpm desktop:bundle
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

- The desktop installer is unsigned: SmartScreen and AV warnings are expected. Code signing,
  auto-update, macOS/Linux, MSI, opening an arbitrary library file, and a backup UI remain
  future work.
- Visual/DevTools inspection inside WebView2 remains a manual check; Playwright cannot drive
  it.
- Hosted identity (email+password login, token expiry/rotation) is the next planned slice;
  import/export of planning history remains future product work.
- The initial commit is `6530202`; the desktop packaging changes are not committed yet.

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

The desktop packaging verification (2026-10-31):

- `pnpm desktop:backend:build` produces the one-dir backend; `pnpm desktop:smoke` passes
  readiness, `/health`, 401 without the launch token, 200 with it, schema 7, and clean stdin
  shutdown.
- `pnpm desktop:bundle` produces `FSRS Cards_0.1.0_x64-setup.exe` (21.2 MiB). Installing it
  per-user, launching it twice (migration then fast start), the single-instance guard, the
  graceful and forced sidecar shutdown, WAL checkpointing, and uninstall were verified.
- Test counts: 164 backend passed / 4 PostgreSQL skipped, 8 api-client, 14 workbench,
  10 Playwright, and 3 Rust unit tests.

## Deferred to later slices

- Hosted identity is the next planned slice (ADR 0023): email+password, expiring tokens, and
  login UI. Other product-driven items remain in Open decisions.

## Open decisions

- **Priority-weighted random curve** — pin before adding the priority-weighted randomization
  mode (off/within-band/exploration are implemented).
- Percentile tie handling and the reference-scope selector.
- Session history UI and optional session names.
- How multiple library files keep distinct library IDs (the local profile is created lazily).
- Presentation-row retention for multiple choice.
- ~~PyInstaller sidecar vs bundled Python~~ — resolved by ADR 0022 (PyInstaller one-dir
  shipped as a Tauri bundle resource).
- Purge strategy for soft-deleted content and its review history.
- Menu bar and full keyboard map once File/Edit/View actions exist.
- Hosted identity: email+password is chosen; ADR 0023 must still settle registration policy
  (admin-created vs open), verification email, refresh strategy, rate limiting, and password
  policy (v1 uses management-issued bearer tokens only).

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
