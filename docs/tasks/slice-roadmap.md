# Slice Roadmap and Handoff

- **Status:** All v1 slices (0–9), desktop packaging (10), hosted identity (11), and library
  safety (12: import-to-review polish and desktop backups/restore) complete. PostgreSQL,
  email/password accounts with expiring tokens, an unsigned Windows installer, automatic
  local backups, and the gated PostgreSQL suite are implemented.
- **Baseline:** commits `6530202` (v1), `6af75f3` (desktop packaging), and `ecb673c`
  (hosted identity); slice 12 changes are in the working tree.
- **Verification at this baseline (2026-10-31):** 201 backend tests passed and 7 PostgreSQL
  tests skipped without `TEST_POSTGRES_URL`; the gated PostgreSQL suite passes 7 tests.
  11 api-client tests, 31 workbench tests, 12 local-mode Playwright tests (including
  import→review and backup-list/create), and 5 Rust unit tests pass. Migration round-trip
  (`upgrade → downgrade base → upgrade`, schema 8), `ruff`, `mypy`, `tsc`, Vite build,
  `cargo check`, the frozen sidecar smoke (schema 8, backup API), an NSIS installer
  build/install/launch, and a packaged restore/rollback drill were verified.

## How to resume in a new session

Read, in this order:

1. `CLAUDE.md` — commands, boundaries, invariants.
2. This file — current slice and next steps.
3. `docs/architecture/` — overview, domain model, database, scheduling, workbench.
4. `docs/decisions/0001`–`0024` — accepted decisions; do not re-litigate them (0020 settles
   exam-vs-user priority as plan-first; 0022 settles desktop packaging; 0023 settles hosted
   identity; 0024 settles local backups/restore).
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
pnpm workbench:e2e
pnpm workbench:e2e:auth
cd apps/desktop/src-tauri; cargo test; cd ../../..
pnpm desktop:check
pnpm desktop:backend:build
pnpm desktop:smoke
```

Do not prompt only "build using PROJECT_BRIEF.md". The brief states requirements; it does
not describe what exists or which decisions are settled.

## What exists now (slice 12)

- **Backend:** migrations `0001`–`0008` (schema version 8); fsrs-core store; content and
  authoring; all session modes with daily accounting; reviews/statistics; multiple-choice
  presentation; Settings; exam planning/staleness; native JSON and CSV/TSV import/export;
  email/password identity; expiring bearer tokens; online SQLite backups and maintenance
  endpoints; PostgreSQL support.
- **Hosting:** `AUTH_MODE=local|bearer`, Argon2id accounts, open registration behind
  `REGISTRATION_ENABLED`, expiring hashed tokens, login/logout, in-process login/registration
  rate limiting, admin password reset, cross-user isolation, CORS configuration, optional
  JSON logging, PostgreSQL daily-slot row locks, and a gated PostgreSQL suite (store
  contract, concurrency, schema, bearer auth, identity).
- **Deployment:** prepared-context Docker image, compose with PostgreSQL, migration
  entrypoint, health check, `.env.example`, account/token runbook, and hosted identity
  configuration. Hosted static serving is deferred.
- **Contracts/UI:** the complete workbench covers authoring, sessions, review, MC shuffling,
  weighted/ahead/filtered modes, statistics, plans, settings, import/export, the browser
  login/register/sign-out gate, and a Settings "Data & backups" section. Import supports file
  inputs, a sample CSV, header-aware mapping, a post-import refresh, and a "Review these
  cards" action. Desktop local mode skips login.
- **Desktop:** thin Tauri 2 shell with a bundled PyInstaller one-dir backend, Rust-side
  process lifecycle and single-instance guard, dynamic loopback transport, a per-launch
  bearer token, migrate-on-start into the local app-data library, automatic pre-migration and
  daily snapshots, in-app restore with rollback, and an unsigned per-user NSIS installer.
  `pnpm desktop:smoke` gates the frozen backend, including the backup API.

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
| 11 | Hosted email/password identity and login UI | Complete |
| 12 | Import-to-review polish and desktop backups/restore | Complete |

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

Verified at slice 10: frozen backend smoke (schema 7, `/health`, 401/200 token), 21.2 MiB
installer built, installed per-user, launched twice (migration then fast start),
single-instance focus, graceful and forced shutdown of the sidecar, WAL checkpoint on normal
exit, and uninstall. (Slice 11 re-verifies the rebuilt installer at schema 8.)

### Slice 11 (summary)

ADR 0023 adds hosted email/password identity:

- **Data:** migration `0008_identity` adds normalized unique `users.email`,
  `users.password_hash` (Argon2id), `users.is_active`, and `api_tokens.expires_at`; schema
  version 8.
- **Identity:** `/v1/auth/config`, `/register`, `/login`, `/me`, `/logout`; open
  registration behind `REGISTRATION_ENABLED`; 30-day opaque bearer tokens by default; logout
  revokes the current token; `reset_password.py` rotates the hash and revokes all tokens.
- **Security:** Argon2id password hashing, generic credential failures, active-user and
  expiry checks, in-process fixed-window login/registration limits with `Retry-After`,
  `HTTPBearer` documented on protected operations, and no local-mode login.
- **UI:** the workbench probes auth config/me, shows `LoginScreen` only for hosted login,
  stores only the token in localStorage, handles session 401s by returning to login, and
  offers sign-out in the header. The desktop keeps using its launch token and skips login.
- **Tests:** password/limiter/email units, identity HTTP integration, migration 0008,
  PostgreSQL parity, OpenAPI snapshot, client auth/401 tests, workbench session/auth tests,
  and the hosted auth Playwright suite.

Verified: 185 backend tests passed / 6 skipped, 6 PostgreSQL tests, 10 api-client tests,
26 workbench tests, 10 local Playwright tests + 1 hosted auth test, 3 Rust tests, schema 8
migration round-trip, frozen sidecar smoke at schema 8, and the rebuilt 21.8 MiB installer
launched to the workbench with no login screen. Hosted registration/login/logout were
exercised in the browser; the packaged desktop still opens directly into the library.

### Slice 12 (summary)

ADR 0024 adds desktop library safety and makes the import-to-review loop obvious:

- **Import:** TransferPanel file inputs (CSV/TSV and JSON), a tracked sample CSV, header-aware
  field/tag/priority pickers, a JSON schema-version contract fix (8), a post-import
  `library.changed` refresh for the Notes panel, and a "Review these cards" action that opens
  Review. The Welcome panel now has a three-step quick start. No new import semantics: CSV
  cards are still NEW, additive, and subject to the preset new-card limit.
- **Backups:** an online SQLite backup service writes integrity-checked snapshots under
  `<library_dir>/backups/` (daily/pre-migration/manual/pre-restore), retains the newest 10
  daily snapshots, and exposes list/create through `/v1/maintenance/backups`. The desktop
  sidecar snapshots before migrating an older library and once per launch day after
  migration.
- **Restore:** Rust validates the selected backup, stops the sidecar, keeps a transient
  rollback copy of the library + WAL/SHM, replaces it, relaunches, and rolls back on failure.
  The Settings "Data & backups" section lists snapshots, creates one, reveals the folder, and
  performs a two-step restore; hosted PostgreSQL reports `supported: false` and keeps
  `pg_dump` guidance.
- **Tests:** online WAL backup/integrity/retention units, maintenance API/auth, startup
  pre-migration/daily tests, an import→review backend test, OpenAPI/client backup tests,
  import-review and backup Playwright specs, and Rust name/path/rollback tests.

Verified: 201 backend tests passed / 7 skipped, 7 PostgreSQL tests, 11 api-client tests,
31 workbench tests, 12 local Playwright tests, 5 Rust tests, the frozen sidecar smoke with
backup API, and a packaged end-to-end drill: manual backup → restore (post-backup note
removed, pre-restore backup present) → corrupt-backup restore (rolled back, current library
preserved). Installer: 21.86 MiB. No schema migration in this slice.

## v1, desktop packaging, hosted identity, and library safety complete — verification and handoff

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
pnpm workbench:e2e:auth
cd apps/desktop/src-tauri; cargo test; cd ../../..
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
  auto-update, macOS/Linux, MSI, and opening an arbitrary library file remain future work.
- Backups are unencrypted full-library SQLite files. Daily snapshots are capped at 10, but
  manual/pre-migration/pre-restore snapshots are not auto-pruned; daily snapshots are created
  only on launch. Restore is desktop-only and reloads the app. Hosted PostgreSQL backups
  remain operator-run `pg_dump`/`pg_restore`; no hosted backup automation is included.
- Import remains additive and non-idempotent (re-importing duplicates notes); multiple-choice
  option columns are HTTP-only; JSON import is content transfer, requires an empty library,
  and is not a full backup. Import/export of planning history remains future.
- Visual/DevTools inspection inside WebView2 remains a manual check; Playwright cannot drive
  it, though the packaged restore drill used the WebView2 debugging protocol.
- Hosted identity has no email verification, email-based password reset, OAuth, or refresh
  tokens; recovery is an admin CLI. The browser token lives in localStorage, so hosted
  deployments require HTTPS and a strict CSP. The rate limiter is per process (one uvicorn
  worker). Hosted static serving, per-user layout scoping, account-deactivation UI, and
  token rotation remain future work.
- Commits: `6530202` (v1), `6af75f3` (desktop packaging), `ecb673c` (hosted identity); the
  slice 12 changes are not committed yet.

### Post-handoff verification (2026-10-31)

The previously blocked hosted checks were executed locally with Docker Desktop running:

- PostgreSQL 16: all 7 gated tests in `tests/integration/postgres` pass (store contract,
  concurrent daily-slot claims, schema version/tables, bearer auth, identity columns/index,
  register/login/logout/expiry, and backups reporting unsupported).
- Docker Compose (re-run for slice 11): `scripts/prepare_deploy_context.py` stages the
  context, the image builds with the identity dependencies, the entrypoint applies migrations
  `0001`–`0008`, `/health` returns 200, unauthenticated `/v1/decks` returns 401, registration
  returns 201, `/v1/auth/me` and `/v1/decks` return 200 with the token, login/logout work
  (revoked token 401), duplicate email is 409, a weak password is 422, and
  `reset_password.py` revokes the active token and enables the new password.
  `library_meta.schema_version` is 8 in PostgreSQL.
- Fixed while verifying: the staging script now excludes `.git` (it previously copied both
  sibling repositories' Git metadata into the Docker context) and removes read-only files
  on Windows; the Dockerfile installed `exam_revision` while the staged directory is
  `exam-revision`.

The desktop packaging verification (2026-10-31):

- `pnpm desktop:backend:build` produces the one-dir backend; `pnpm desktop:smoke` passes
  readiness, `/health`, 401 without the launch token, 200 with it, local auth config/me,
  schema 8, backup list/create, and clean stdin shutdown.
- `pnpm desktop:bundle` produces `FSRS Cards_0.1.0_x64-setup.exe` (21.86 MiB). Installing it
  per-user, launching it twice (migration then fast start), the single-instance guard, the
  graceful and forced sidecar shutdown, WAL checkpointing, and uninstall were verified. The
  slice 12 rebuild was launched directly into the workbench (no login screen) and exercised
  through WebView2 debugging: create a manual backup, restore it (post-backup note removed;
  pre-restore backup present), then restore a corrupted backup and confirm the rollback
  preserved the current library. Both restore attempts restarted the sidecar successfully.
- Test counts: 201 backend passed / 7 PostgreSQL skipped, 11 api-client, 31 workbench,
  12 local Playwright, 7 PostgreSQL, and 5 Rust unit tests.

## Deferred to later slices

- Hosted webapp static serving (nginx/compose web service) and a strict hosted CSP.
- Hosted PostgreSQL backup automation, backup encryption/offsite copies, and scheduled
  snapshots while the desktop app is running.
- Multiple-choice option-column UI for CSV import, duplicate/idempotent CSV import, and
  JSON import into non-empty libraries.
- OAuth, email verification and email-based reset, refresh-token rotation, and
  account-deactivation UI.
- Per-user browser layout scoping (accounts on one browser currently share the layout key).
- Opening an arbitrary library file and restoring from the browser/hosted client.
- Other product-driven items remain in Open decisions.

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
- CSV duplicate handling/idempotency and whether JSON import should ignore soft-deleted rows.
- Backup retention overrides and user-chosen backup destinations (defaults are fixed).
- Menu bar and full keyboard map once File/Edit/View actions exist.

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
