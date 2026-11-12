# FSRS Cards

A local-first, card-only spaced-repetition application. It keeps Anki's note/card
separation and adds exam-date-driven planning from the `exam_revision` library, plus
field-based Multiple Choice: `front`, up to eight choice fields, and a correct-answer
marker, with single-answer cards and a multi-answer clone whose positions are reshuffled
on every repetition. A typed-answer note type compares what you type, and cloze hints are
supported.

The desktop UI is a VS Code-like workbench: an activity bar with a hierarchical Decks
tree, resizable primary and optional secondary sidebars, a contextual sidebar, and a
command palette. **Fast Add** (the activity-bar **+** or `Ctrl/Cmd+Alt+N`) captures a
Basic or Cloze note in a small dialog; its note-type selector follows the types marked
**Include in quick note type selector** in each note type's options, with Basic and Cloze
marked by default. The central workspace shows one panel at a time with no tab strip:
opening anything replaces the current pane, and a top-right workspace bar splits the pane
vertically or horizontally, closes it, or detaches a group into its own window for a
second monitor (ADR 0038). The **Browse** activity is an Anki-style card browser with the
search grammar, filter sidebar, sortable columns, and batch card actions; it embeds the
same card editor as the Notes window in a right or bottom pane at 60% of the workspace,
border-resizable and collapsible (ADR 0039). Fields accept PNG, JPEG, and WebP images up to
10 MB, MP4 video up to 250 MB, and MP3/WAV/M4A/AAC/OGG/FLAC audio up to 80 MB, uploaded,
pasted, or dropped in place; embeds render an image, a video player, or an audio player,
and a **Media Library** browser lists them with filters, note usage, posters/durations, and
removes unused media (ADR 0110, ADR 0129). The secondary sidebar hosts an optional,
in-app study assistant chat: you supply your own Anthropic, OpenAI, or DeepSeek API
key, conversations and its panel-only text size stay in the browser profile, and the
assistant never modifies the library; it reads notes and cards only after you enable the
per-provider library-access consent (ADR 0042). It can also search the web through the
selected provider, on request or when the model judges a search is needed (ADR 0044).
Statistics has two independent views. The original **Statistics** panel shows retention,
workload, forecast, interval distribution, and a session-kind breakdown as tables and
tiles; it is unchanged. The newer **Graphics statistics** activity adds an Anki-style grid
of thirteen graphs (Today, Future Due, Calendar, Reviews, Card Counts, Review Intervals,
Card Stability, Card Difficulty, Card Retrievability, Retention, Hourly Breakdown, Answer
Buttons, and Added), with deck/collection and search scoping. The graphs are grouped into
six tabs — Calendar, Workload, Collection, Retention, Card Memory, and Review Habits —
and each graph can be reordered inside its tab by dragging its grip. Settings → Statistics
chooses which graphs are visible per browser profile. Selecting the Decks activity opens the deck
sidebar and an **Overview** pane laid out as a centered column sized to the review calendar:
its header row (OVERVIEW left, Study Now right) aligns with the summary card's border, the
summary card spans the column while its content keeps the Deck Summary's 420px layout, and
the study-speed/heatmap widgets share that width. The summary shows
New/Learning/Review, Mature/Young, Learned/Unseen, Total
with Done in/on; the widgets show today's study speed, the New/Learn/Reviews/Due/Total
counters, total and past-week study time, and a Review Heatmap-style year grid with streak
summaries. The
same React workbench is intended to ship
as a webapp later; the backend is a FastAPI modular monolith with a portable SQLite library
file.

## Dependencies

This repository depends on two sibling Python packages as editable path dependencies:

- `D:\_Projects\Kuremo\fsrs-full` — authoritative FSRS-6 scheduling and preset
  optimization (import package `fsrs_core`).
- `D:\_Projects\Kuremo\exam_revision` — deadline-driven revision planning.

They are read-only from this repository's point of view. Do not modify them here.
`fsrs-full` is a maturin/Rust project, so `uv sync` builds a native extension and needs a
Rust toolchain (1.77+; the sibling pins 1.97.0). CI checks out both siblings at audited
commit SHAs into the same `Kuremo/...` layout; the required repository variables and token
are in [`docs/SDLC-GOVERNANCE.md`](docs/SDLC-GOVERNANCE.md) §9.2.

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

If a newly added API route returns `Not Found`, the backend was started before that route
existed. Stop and restart `uvicorn` (the Vite server can stay up), then reload the page.

## Import questions and review

1. Open **Import / export** from the contextual sidebar (or `Ctrl/Cmd+K`).
2. Under **CSV / TSV**, choose a deck and note type, then choose a CSV/TSV file or click
   **Load sample CSV**. The header row drives the field and tags/priority pickers. Imported
   notes are created immediately; their cards are NEW and due right away.
3. Click **Review these cards** (or open **Review**) and rate the due cards with FSRS. The
   Review stream recalculates whenever it is opened; it does not require starting a session.
   Use **Start Session** for an explicit filtered, weighted, ahead, or scoped block.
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
  decisions, help topics, and slice roadmap; start at `docs/README.md`.

See [CLAUDE.md](CLAUDE.md) for the always-on developer entry point (routing table,
boundaries, commands) and [docs/README.md](docs/README.md) for the complete documentation
index.

## Desktop app (Windows, unsigned)

The Tauri shell bundles a PyInstaller one-dir backend and starts it automatically on a
random loopback port. Each **local profile** is a complete library under
`%LOCALAPPDATA%\app.fsrscards.workbench\profiles\<id>\library.sqlite`; the app-level
`profiles.json` lists them and logs are written to `logs\api.log`. The first launch creates
and migrates the library. An existing pre-profile `library\` folder moves once into a
profile named **Default**.

Use the command palette (**Switch profile…**, **Create profile…**) or
**Settings → Profile** to add, switch, rename, password-protect, or delete a profile. A
switch restarts the app; an optional password locks a protected profile on every start.
The password is app access only, not file encryption, and there is no recovery beyond
external backups. See [Profiles](docs/help/profiles.md) and ADR 0118.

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

Complete snapshots live in
`%LOCALAPPDATA%\app.fsrscards.workbench\profiles\<id>\backups\` by default for the active
profile. The desktop creates an automatic snapshot every 30 minutes while it is open,
before a schema upgrade, before a restore, and whenever you click **Settings → Data &
backups → Snapshot now**. The section keeps 10 recent, 7 daily, 4 weekly, and 6 monthly
recovery points by default; every count is editable, and manual/pre-restore snapshots
remain until you delete them. Backups and backup settings are per profile; a shared folder
is safe because the app filters by library identity. Media is stored as individual
content-addressed files, so snapshots copy only new files instead of the whole media
database. **Save a backup folder…** writes a self-contained copy, and **Restore from
file…** / **Restore from folder…** validate a backup before the confirmed restore.
Restoring saves a pre-restore snapshot, restarts the app, and rolls back the database and
image folder if the restored library cannot start. Deleting a profile writes a final
portable archive under `profile-archives\` before removing its folder. An optional weekly
(by default) external backup reminder can create a new dated copy under a default parent
folder; it never copies data by itself and only counts manual portable exports. Backups are
unencrypted; protect the backups folder. Hosted PostgreSQL deployments continue to use
`pg_dump`/`pg_restore`.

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
