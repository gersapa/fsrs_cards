# Architecture Overview

- **Status:** All v1 slices plus desktop packaging (10), hosted identity (11), and library
  safety (12) implemented, including PostgreSQL, email/password accounts, bearer tokens, a
  browser login flow, a bundled Windows installer, and automatic/manual desktop backups with
  in-app restore. The local desktop mode remains the default. Post-slice refinements
  (2026-11-01): planner window sync/strict blackout, shell header and secondary-sidebar
  controls, hierarchical Decks activity with organize-mode nest/out/reorder, isolated E2E,
  and CSV row validation. Post-slice refinements (2026-11-02): review-rating shortcuts,
  assistant model selection, server-side web search on all three assistant providers, and
  opt-in read-only assistant library tools (ADRs 0041, 0042, and 0044). Post-slice
  refinements (2026-11-03): positional note-type conversion with per-type drafts,
  field-based Multiple Choice with single/multi-answer presentations, the MC CSV convention,
  typed-answer review, cloze hints, and template-driven Multiple Choice with virtual
  `{{choices}}`/`{{correct_answers}}` tokens, a template-owned answer label, an optional
  `explanation` field, and a self-graded free-recall mode
  (schema 22; ADRs 0046–0050).
- **Date:** 2026-11-03

## System context

```text
React workbench (browser or Tauri)
        │ HTTP JSON (/v1)
        ▼
FastAPI modular monolith ──► fsrs_core      (memory scheduling)
        │               └──► exam_revision  (deadline planning)
        ▼
SQLite library file (one per library)     [PostgreSQL for hosted mode]
```

The desktop shell is thin. It loads the same workbench the browser uses and adds no
feature logic. The backend is one process; background workers are added only when a
feature justifies them.

## Repository boundaries

```text
exam_revision ──► fsrs_core
fsrs_cards ─────► exam_revision, fsrs_core
```

- `fsrs_core` is authoritative for FSRS-6. This repository never reimplements, copies, or
  patches scheduling math, and never edits the sibling package.
- `exam_revision` is a planning library. This repository implements its ports and saves
  its plans, but never moves planning logic into the app.
- `learning-app` is an unrelated sibling. This repository must not import it or share
  its database.

## Backend modules

Modules are created only when a slice uses them:

| Module | Responsibility |
|---|---|
| `health` | Liveness plus dependency/database versions (implemented). |
| `fsrs_store` (infrastructure) | SQLite implementation of the `fsrs_core` persistence ports (implemented). |
| `content` | Note types, notes, card bindings (`card_definitions`), decks, priorities, groups, retention overrides, weight profiles (implemented). |
| `sessions` | Session scopes, modes, ordering, randomization, weighted allocation, ahead/filtered composition, the read-only review stream (`stream_queue`), and `SessionQueueService` (implemented). |
| `reviews` | Review submission (session or sessionless stream), previews, statistics, daily-limit accounting, session tagging, and multiple-choice presentations (implemented). |
| `statistics` | Read-only Anki-style graphics report over active cards, deck/search scope, review logs, maturity, and FSRS memory state; the collection overview endpoint behind the Decks Overview panel (implemented). |
| `planning` | `exam_revision` ports, plans, versions, adjustments, capacity observations, staleness (implemented). |
| `import_export` | Positional CSV/TSV, Notes JSON, and Library JSON import (preview, GUID identity) plus scoped Library JSON/CSV export (note, search/selection, deck/subtree, collection; full or simple CSV) over the documented schema (implemented). |
| `identity` | Local profile, hosted email/password accounts, expiring tokens, login/logout, and login rate limiting (implemented). |
| `maintenance` | SQLite backup snapshots, listing/creation API, and automatic pre-migration/daily snapshots (implemented). |
| `shared` | Error envelope, dependencies, common validation. |

Each module may use `api.py`, `schemas.py`, `models.py` (frozen dataclasses), `ports.py`
(`Protocol`), `service.py`, and `errors.py`; SQLAlchemy adapters live under
`infrastructure/<module>/`. Small modules skip the ceremony.

Modules communicate through typed interfaces and application services, never by reading
another module's tables.

## Frontend

- One panel registry maps panel types to components.
- Panels receive `{instance}` and shared services; they never import another panel, the
  registry, Dockview, or Tauri APIs.
- Cross-panel communication uses a typed event bus carrying IDs, not objects.
- Layouts are versioned, Zod-validated, and contain no note or card content.
- Desktop-only capabilities live behind `src/platform/` adapters.
- The app resolves the backend, probes `/v1/auth/config` and `/v1/auth/me`, and shows a
  login/register gate only when hosted login is enabled. Browser sessions store the token
  in localStorage; the desktop uses its launch token and skips the gate.

## Runtime

| Environment | Backend | Database | Frontend |
|---|---|---|---|
| Development | uvicorn `127.0.0.1:8000` | `apps/api/data/library.sqlite` | Vite `127.0.0.1:5173` |
| Desktop | PyInstaller one-dir sidecar on an ephemeral loopback port | `%LOCALAPPDATA%\app.fsrscards.workbench\library\library.sqlite` | Tauri WebView |
| Hosted web | FastAPI (Docker) | PostgreSQL | browser (workbench hosted separately) |

Hosted mode sets `AUTH_MODE=bearer` and resolves SHA-256-hashed API tokens to users; local
mode uses the single local profile. CORS origins and JSON logging are environment-driven.
See `deploy/README.md` and ADR 0021.

Hosted users register with a unique normalized email and an Argon2id password
(`REGISTRATION_ENABLED`), then log in to receive an opaque bearer token with an expiry
(default 30 days). Token resolution requires an unrevoked, unexpired token and an active
user; logout revokes the current token. Login and registration are rate-limited in-process
and return `429` with `Retry-After`. There is no email verification or email-based password
reset; operators use `reset_password.py`. Local mode rejects login/register/logout and never
shows the login screen. Hosted static hosting is a later deployment slice. See ADR 0023.

The desktop installer ships the Python backend as a PyInstaller one-dir resource. Rust
launches it at `127.0.0.1:0`, reads the port from a stdout ready event, and exposes the base
URL plus a per-launch bearer token to the workbench through the `backend_info` command. In
local mode a configured `FSRS_API_TOKEN` makes business endpoints require that token;
`/health` stays open. The sidecar migrates the local app-data library before serving, refuses
a newer schema, checkpoints WAL on clean shutdown, and exits when the Tauri shell closes its
stdin pipe. CORS allows the Tauri origins; the production CSP permits only self assets,
Tauri IPC, and `http://127.0.0.1:*`. See ADR 0022.

The desktop sidecar keeps online SQLite snapshots beside the library under `backups/`
(pre-migration, daily, manual, pre-restore), and Rust can restore one by stopping the
sidecar, replacing the library with a transient rollback copy in hand, and relaunching.
Hosted PostgreSQL backups remain operator `pg_dump`/`pg_restore`. The Transfer panel reads
files, offers a sample CSV, and refreshes other panels after an import. Backed-up snapshots
contain the whole local library and are unencrypted.

The dev workbench still proxies `/api/*` to the backend; only packaged builds use the
dynamic loopback transport.
