# FSRS Cards

A local-first, card-only spaced-repetition application. It keeps Anki's note/card
separation and adds exam-date-driven planning from the `exam_revision` library, plus
multiple-choice cards whose option positions are reshuffled on every repetition.

The desktop UI is a VS Code-like workbench: an activity bar with a hierarchical Decks
tree, resizable primary and optional secondary sidebars, a contextual sidebar, and a
command palette. The central workspace shows one panel at a time with no tab strip:
opening anything replaces the current pane, and a top-right workspace bar splits the pane
vertically or horizontally, closes it, or detaches a group into its own window for a
second monitor (ADR 0038). The **Browse** activity is an Anki-style card browser with the
search grammar, filter sidebar, sortable columns, and batch card actions; it embeds the
same card editor as the Notes window in a right or bottom pane at 60% of the workspace,
border-resizable and collapsible (ADR 0039). The secondary sidebar hosts an optional,
browser-only study assistant chat: you supply your own Anthropic, OpenAI, or DeepSeek API
key, conversations and its panel-only text size stay in the browser profile, and the
assistant never reads or modifies the library (ADR 0037). The same React workbench is
intended to ship as a webapp later; the backend is a FastAPI modular monolith with a
portable SQLite library file.

## Dependencies

This repository depends on two sibling Python packages as editable path dependencies:

- `D:\_Projects\Kuremo\fsrs-core` — authoritative FSRS-6 memory scheduling.
- `D:\_Projects\Kuremo\exam_revision` — deadline-driven revision planning.

They are read-only from this repository's point of view. Do not modify them here.

## Quick start

```powershell
cd apps/api
uv sync
uv run alembic upgrade head
uv run uvicorn fsrs_cards_api.main:app --reload --port 8000
```

In another terminal:

```powershell
pnpm install
pnpm workbench:dev
```

Open <http://127.0.0.1:5173>. The workbench proxies `/api` to the backend on port 8000.

## Import questions and review

1. Open **Import / export** from the contextual sidebar (or `Ctrl/Cmd+K`).
2. Under **CSV / TSV**, choose a deck and note type, then choose a CSV/TSV file or click
   **Load sample CSV**. The header row drives the field and tags/priority pickers. Imported
   notes are created immediately; their cards are NEW and due right away.
3. Click **Review these cards** (or open **Review → Start a session**, or **Start Session**
   for a scoped session) and rate them with FSRS.
4. New cards are introduced under the preset's daily new-card limit (default 20). Raise the
   preset limit in Settings or use Start Session's **New cards** allowance override to
   introduce more today.

Native JSON is content transfer, not a full backup: it requires an empty library and excludes
planning history. Use Settings → Data & backups for complete snapshots.

## Layout

- `apps/api` — FastAPI backend, SQLAlchemy Core, Alembic migrations.
- `apps/workbench` — React + Vite + Dockview workbench.
- `apps/desktop` — thin Tauri 2 shell.
- `packages/api-client` — generated OpenAPI types and typed client.
- `docs` — SDLC governance, the project initialization report, product brief, architecture,
  decisions, and slice roadmap.

See `CLAUDE.md` for the full developer guide.

## Desktop app (Windows, unsigned)

The Tauri shell bundles a PyInstaller one-dir backend and starts it automatically on a
random loopback port. The library lives in
`%LOCALAPPDATA%\app.fsrscards.workbench\library\library.sqlite`; logs are written to
`logs\api.log` beside it. The first launch creates and migrates the library.

```powershell
pnpm install
pnpm desktop:backend:build   # PyInstaller backend (requires `uv sync --group build`)
pnpm desktop:smoke           # frozen backend readiness, auth, schema, shutdown
pnpm desktop:bundle          # unsigned per-user NSIS installer
```

The installer is written to
`apps/desktop/src-tauri/target/release/bundle/nsis/FSRS Cards_0.1.0_x64-setup.exe`.
It is unsigned, so Windows SmartScreen may warn. Code signing, auto-update, macOS/Linux,
and MSI packaging are future work.

For development, keep the API and Vite separate (`pnpm api:dev` then `pnpm desktop:dev`);
packaging is opt-in. Set `FSRS_CARDS_SPAWN_BACKEND=1` to make a dev shell launch the built
sidecar instead.

### Backups and restore

Complete SQLite snapshots live in
`%LOCALAPPDATA%\app.fsrscards.workbench\library\backups\`. The desktop creates a snapshot
before a schema upgrade, once per launch day, before a restore, and whenever you click
**Settings → Data & backups → Back up now**. Ten daily snapshots are kept; other snapshots
remain until you delete them. Restoring is confirmed twice, saves a pre-restore snapshot,
restarts the app, and rolls back if the restored library cannot start. Backups are
unencrypted and contain the entire local library; protect the backups folder. Hosted
PostgreSQL deployments continue to use `pg_dump`/`pg_restore`.

## Hosted deployment

The same API runs against PostgreSQL with bearer-token authentication:

```powershell
python scripts/prepare_deploy_context.py
cd deploy
Copy-Item .env.example .env   # set POSTGRES_PASSWORD and CORS_ORIGINS
docker compose up --build -d
```

Hosted users register with email/password when `REGISTRATION_ENABLED=1`, or an operator
creates them with `create_user.py --email ... --password-stdin`. Sessions are expiring
opaque bearer tokens (30 days by default) stored in the browser's localStorage. There is no
email verification or email-based password reset; use `reset_password.py` to set a new
password and revoke the user's tokens.

```powershell
echo "new-long-password" | docker compose exec -T api python /app/scripts/reset_password.py `
  --email learner@example.com --password-stdin
```

The hosted workbench must be served over HTTPS and its origin added to `CORS_ORIGINS` (or
served behind the same origin/reverse proxy as the API). A committed static-hosting service
is future work.

See `deploy/README.md` for account management, configuration, backups, and the PostgreSQL
test suite.
