---
title: "Architecture Overview"
summary: "The desktop shell is thin. It loads the same workbench the browser uses and adds no feature logic. The backend is one process; background workers are added…"
status: "Active"
date: "2026-11-18"
---

# Architecture Overview

- **Status:** Architecture of record for the implemented system: monolithic backend, shared
  workbench, thin desktop shell, hosted mode, and library safety. Current slice and
  refinement state lives in `docs/tasks/slice-roadmap.md`; this document describes the
  design that exists, not a delivery log.
- **Date:** 2026-11-18

## System context

```text
React workbench (browser or Tauri)
        │ HTTP JSON (/v1)
        ▼
FastAPI modular monolith ──► fsrs-full      (FSRS-6 scheduling + optimization)
        └──────────────────► fsrs-exam-optimizer ──► fsrs-full
        ▼
SQLite library file (one per library)     [PostgreSQL for hosted mode]
```

The desktop shell is thin. It loads the same workbench the browser uses and adds no
feature logic. The backend is one process; background workers are added only when a
feature justifies them.

## Repository boundaries

```text
fsrs_cards ─────► fsrs-full
fsrs_cards ─────► fsrs-exam-optimizer ─────► fsrs-full
```

- `fsrs-full` (import package `fsrs_core`) is authoritative for FSRS-6 scheduling and
  parameter optimization. This repository never reimplements, copies, or patches that
  math, and never edits the sibling package.
- `fsrs-exam-optimizer` ships the **Revision Planner 0.2.1** (import package
  `revision_planner`). The app imports it only through `infrastructure/exam_optimizer/`
  (ADR 0174) and uses it behind the Revision Simulator for forward strategies and all five
  backward goals, on either a synthetic collection or the profile's own cards. It never
  writes cards, `due`, logs, or presets (ADR 0225).
- `learning-app` is an unrelated sibling. This repository must not import it or share
  its database.

## Sibling library references

Both are editable path dependencies from `apps/api`:

- `../../../Kuremo/fsrs-full` — package `fsrs_core`, authoritative FSRS-6 scheduling,
  parameter optimization, and persistence ports.
- `../../../fsrs-exam-optimizer` — package `revision_planner`, the Revision Planner 0.2.1
  over `fsrs-full`.

Read before scheduling or planning work (paths are relative to the repository root):

- `../Kuremo/fsrs-full/AGENTS.md`, `../Kuremo/fsrs-full/docs/architecture.md`,
  `../Kuremo/fsrs-full/docs/db-contract.md`, `../Kuremo/fsrs-full/docs/optimization.md`,
  `../Kuremo/fsrs-full/docs/simulation.md`
- `../fsrs-exam-optimizer/CLAUDE.md` and `docs/{API,INTEGRATION,ARCHITECTURE}.md` for the
  Revision Planner API (the 0.3.0 design docs are preserved at the
  `archive/pre-reset-0.3.0` tag)

CI checks out `fsrs-full` at the SHA pinned by `FSRS_FULL_REF` and
`fsrs-exam-optimizer` at the `fsrs_exam_optimizer_ref` default in
`.github/actions/checkout-siblings/action.yml`; see
[SDLC governance](../SDLC-GOVERNANCE.md) §9.2. Never modify either sibling from this
repository.

## Backend modules

Modules are created only when a slice uses them:

| Module | Responsibility |
|---|---|
| `health` | Liveness plus dependency/database versions (implemented). |
| `fsrs_adapter` (infrastructure) | SQLite implementation of the `fsrs_core` persistence ports (implemented). |
| `exam_optimizer` (infrastructure) | Read-only adapter over `revision_planner` 0.1.0: defaults document, synthetic and profile snapshots, scenario mapping, forward/backward runner, card comparison, and the child-process job entry point (implemented, ADR 0225). | implemented |
| `revision_simulator` | In-memory job registry and `/v1/revision-simulations` endpoints (defaults, save/clear saved defaults, create, poll) that run the adapter in a dedicated worker process; saved defaults are one per-user row per data source (implemented, ADRs 0225 and 0226). | implemented |
| `content` | Note types, notes, card bindings (`card_definitions`), decks, importance tiers, groups, retention overrides, weight profiles (implemented). |
| `recycle_bin` | Content Recycle Bin over soft-deleted notes and cards: filtered/paged listing, batch restore by deletion batch, and the user-confirmed permanent purge that also erases review history (implemented, ADR 0152). |
| `media` | `library.media.sqlite` metadata plus the content-addressed `library.media/` blob folder: image/video/audio signature validation and metadata probing, per-user SHA-256 dedupe, friendly storage names and index, authenticated content bytes, note usage and used-by references via the content service, filtered/sorted/paged library listing, and unused-only deletion (implemented, ADRs 0105/0110/0116/0129). |
| `sessions` | Session scopes, modes (normal/weighted/filtered), ordering, randomization, weighted allocation, ahead/filtered composition, the read-only review stream (`stream_queue`), and `SessionQueueService` (implemented). |
| `reviews` | Review submission (session or sessionless stream), previews, history rows, per-card review-state and timing aggregates in the review card context, daily-limit accounting, session tagging, and multiple-choice presentations (implemented, ADR 0249). |
| `statistics` | Read-only Anki-style graphics report over active cards, deck/search scope, review logs, maturity, and FSRS memory state; the collection overview endpoint behind the Decks Overview panel (implemented). |
| `simulation` | Read-only workload forecasts and retention comparisons through the app-owned scoped fsrs unit of work; Schedule/Upstream engines, deck/query scope, and the Simulation panel (implemented, ADR 0109). |
| `import_export` | File-first import with manifest-authoritative inspection for Tab/Pipe-delimited text, Library JSON, `.fsz`/`.fszd` archives, and `.fszc` v2 containers; a shared positional delimited engine for mixed note types and decks, one-transaction delimited imports, comma tag lists with quoting, source fill, a bounded import report registry with full-log CSV, notes/cards table exports, full/fresh `.fsz` and `.fszd` export, UWorld v2 export, and staged atomic split-set import with an in-archive set block (implemented, ADRs 0156–0157, 0160). |
| `assistant` | Durable proposal batches/items/events: validate note drafts against the target note type, group the AI Inbox by deck, and apply an approved batch through the content service in one transaction (implemented, slice A2). |
| `retrieval` | Local multilingual ONNX embeddings, a derived vector index (SQLite sidecar or hosted table), cosine search with browser-grammar filters, and bounded index/status/rebuild endpoints (implemented, slice A3; multilingual model since ADR 0070). |
| `bridge` | Scoped automation-token surface for an external MCP assistant: read tools plus proposal creation and inbox counts, with no approval or destructive endpoint (implemented, slice A8). |
| `identity` | Local profile, hosted email/password accounts, expiring tokens, login/logout, and login rate limiting (implemented). |
| `profiles` | Local desktop profile status, optional password unlock/set/change/remove, rename, and delete preparation (implemented, ADR 0118). Mounted only in local mode. |
| `maintenance` | SQLite backup snapshots (paired with media metadata, a manifest, and an incremental media store), listing/creation/validation/export API, and pre-migration plus 30-minute GFS automatic snapshots (implemented, ADRs 0115–0117). |
| `shared` | Error envelope, dependencies, common validation. |

Each module may use `api.py`, `schemas.py`, `models.py` (frozen dataclasses), `ports.py`
(`Protocol`), `service.py`, and `errors.py`; SQLAlchemy adapters live under
`infrastructure/<module>/`. Small modules skip the ceremony.

Modules communicate through typed interfaces and application services, never by reading
another module's tables.

## Frontend

- One derived panel registry maps panel types to lazily loaded components; each panel
  declares its own type and config in `src/panels/<dir>/definition.ts` (ADR 0140).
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
| Desktop | PyInstaller one-dir sidecar on an ephemeral loopback port | `%LOCALAPPDATA%\app.fsrscards.workbench\profiles\<id>\library.sqlite` | Tauri WebView |
| Hosted web | FastAPI (Docker) | PostgreSQL | browser (workbench hosted separately) |

Hosted mode sets `AUTH_MODE=bearer` and resolves SHA-256-hashed API tokens to users; local
mode uses the active desktop profile. CORS origins and JSON logging are environment-driven.
See `deploy/README.md` and ADR 0021.

The desktop manages **multiple local profiles**, each a complete library pair under
`%LOCALAPPDATA%\app.fsrscards.workbench\profiles\<id>\`. An app-level `profiles.json`
registry lists them and records the active profile; it stores no card content. The
registry is versioned JSON with atomic writes, a `.bak` copy, quarantine, and rebuild
from profile folders; it stays JSON because it is a tiny single-writer index the shell
needs before the Python backend starts, and the shell has no SQLite dependency (ADR 0150).
One profile is active per running backend. A switch stops the sidecar, updates the
registry, launches the new `LIBRARY_PATH`, and reloads. Removing the last profile is
allowed: the shell creates a new empty **Default**, makes it active, and starts its
backend, so the registry is never empty. The old single `library/` folder migrates once
into a profile named **Default**. Profile-level browser preferences are namespaced by the
local `user_id`; theme and layout stay device-level. The desktop shell opens the main
window maximized by default and saves a resized or moved window's placement per profile in
`window-state.json`. See ADR 0118, ADR 0150, and [Profiles help](../help/profiles.md).

Local profiles may set an optional password. The backend holds a process-level unlocked
flag initialized from `users.password_hash`, so a protected profile locks on every start
and switch restart. Business endpoints return `423 profile_locked` until
`POST /v1/profiles/unlock` succeeds; the lock screen appears before `/v1/auth/me`. The
password is app access only, not file encryption, and there is no recovery: the lock screen
can erase the profile after a typed-name confirmation. Deletion prepares a portable
archive outside the profile and then removes the folder; erase and forget follow the same
removal transition. If the removed profile was the last one, a new empty Default is created
and opened. Hosted accounts are unchanged and still use email/password login.

Hosted users register with a unique normalized email and an Argon2id password
(`REGISTRATION_ENABLED`), then log in to receive an opaque bearer token with an expiry
(default 30 days). Token resolution requires an unrevoked, unexpired token and an active
user; logout revokes the current token. Login and registration are rate-limited in-process
and return `429` with `Retry-After`. There is no email verification or email-based password
reset; operators use `reset_password.py`. Local mode rejects login/register/logout and never
shows the login screen. Hosted browsers seal account-scoped local data at sign-out with a
server-derived per-account key (`STORAGE_KEY_SECRET`) and restore it after login
(ADR 0211). Hosted static hosting is a later deployment slice. See ADR 0023.

The desktop installer ships the Python backend as a PyInstaller one-dir resource. Rust
launches it at `127.0.0.1:0`, reads the port from a stdout ready event, and exposes the base
URL plus a per-launch bearer token to the workbench through the `backend_info` command. In
local mode a configured `FSRS_API_TOKEN` makes business endpoints require that token;
`/health` stays open. The sidecar checks the local app-data library before serving (skipping
Alembic when it is already at the expected schema and revision), refuses a newer schema,
announces `ready` after the media-store safety checks and app construction, then runs the
due automatic snapshot and the media sweep in a post-ready thread (ADR 0120). It checkpoints
WAL on clean shutdown and exits when the Tauri shell closes its stdin pipe. CORS allows the
Tauri origins; the production CSP permits only self assets, Tauri IPC, and
`http://127.0.0.1:*`. See ADR 0022.

The main Tauri window sets `dragDropEnabled: false`; otherwise Tauri replaces WebView2's
drop handler and HTML5 drag/drop (deck organize, graph reorder, field reorder) does not
work on Windows. Changing `tauri.conf.json` requires restarting `pnpm desktop:dev` or
rebuilding the packaged app.

The desktop sidecar keeps online SQLite snapshots beside the active profile's library
under `backups/` (pre-migration, automatic, manual, pre-restore), and Rust can restore one
by stopping the sidecar, replacing the library with a transient rollback copy in hand, and
relaunching. Backups and backup settings are per profile; a shared backup folder is safe
because listings and pruning filter by `library_meta.library_id`. Final profile-delete
archives are self-contained folders under `profile-archives/`, outside the profile. Hosted
PostgreSQL backups remain operator `pg_dump`/`pg_restore`. The Transfer panel inspects
files before writing, stages split sets before one atomic commit, and refreshes other panels
after an import. Backed-up snapshots contain the whole active profile and are unencrypted.

The dev workbench still proxies `/api/*` to the backend; only packaged builds use the
dynamic loopback transport.
