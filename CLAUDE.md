# CLAUDE.md

Always-on operating guide: repository identity, document routing, hard boundaries, commands,
layout, and the verification gate. Task-specific behavior lives in [docs/](docs/README.md);
read the owning document before changing a subject.

## What this repository is

`fsrs_cards` is a local-first, card-only spaced-repetition application. It keeps Anki's
note/card separation, uses `fsrs-full` (import package `fsrs_core`) as the authoritative
FSRS-6 scheduler and preset optimizer, and has a read-only `fsrs-exam-optimizer` adapter.
The desktop UI is a VS Code-like React workbench shared with a future webapp; the backend is a
FastAPI modular monolith over a portable SQLite library pair (PostgreSQL when hosted).

This is a fresh repository: do not import or copy code from the sibling `learning-app`;
reuse its proven patterns only. Current state: v1 slices 0–19, desktop packaging, hosted
identity, library safety, refinements, browser search, the resizable browser filter
sidebar and full tag tree, the browser column/metric/thumbnail/reschedule slices, image media, the Image Occlusion note type, read-only simulation, the advisory exam planner and explicit optimizer sessions, optimizer cadence and day rollover, planner scenario controls, the read-only policy comparison, calibration readiness, the personalized grade-model opt-in, the Media Library browser, content-addressed media, tiered automatic backups, desktop local profiles, external backup reminders, Media Library maintenance (resizable columns/thumbnails, rename, Zotero-style tags, name+tag search, confirmed delete, Recycle Bin, context-aware tag suggestions with advanced settings), the unified Import/Export redesign (file-first mixed CSV, `.fsz`/`.fszd` archives, UWorld `.fszc` v2 with app export, notes/cards tables, unified import reports, and `partNN` atomic split sets), standalone note type export/import as a single `.fsznt` file, video/audio media, the 21-field Uworld Qbank exporter spec with source fill, 512-character nested note tags, per-record import progress with cooperative cancel, and per-deck/today-only daily limits are complete. Active schema versions are in [Database](docs/architecture/database.md); the decision history is in the [ADR index](docs/decisions/README.md); [roadmap](docs/tasks/slice-roadmap.md) is the handoff.

## Read before you work

Every substantial session reads this file, [docs/SDLC-GOVERNANCE.md](docs/SDLC-GOVERNANCE.md),
[docs/tasks/ownership.md](docs/tasks/ownership.md), and [docs/tasks/slice-roadmap.md](docs/tasks/slice-roadmap.md). Then route by task:

| Task area | Read first | Key ADRs |
|---|---|---|
| Requirements and scope | [Product brief](docs/product/PROJECT_BRIEF.md) | — |
| Process, gates, releases | [SDLC governance](docs/SDLC-GOVERNANCE.md) | — |
| Current slice, workstreams, and handoff | [Slice roadmap](docs/tasks/slice-roadmap.md), [Ownership](docs/tasks/ownership.md) | 0138 |
| System context, modules, runtime, auth, desktop profiles | [Overview](docs/architecture/overview.md), [Profiles help](docs/help/profiles.md) | 0001, 0005, 0021–0024, 0118 |
| Notes, note types, templates | [Domain model](docs/architecture/domain-model.md) | 0004, 0030–0033, 0046, 0047, 0050, 0058, 0106, 0108, 0128 |
| Scheduling, queues, sessions | [Scheduling](docs/architecture/scheduling.md), [Simulation](docs/architecture/simulation.md) | 0005, 0012–0018, 0045 |
| Storage, schema, migrations, backups, media store | [Database](docs/architecture/database.md) | 0003, 0021, 0023, 0024, 0105, 0115, 0116, 0117, 0118, 0129 |
| UI, panels, layout, events, assistant | [Workbench](docs/architecture/workbench.md), [Assistant](docs/architecture/assistant.md) | 0009, 0029, 0035–0044, 0051, 0059–0062 |
| Note identity and future sync | [Synchronization](docs/architecture/synchronization.md) | 0053 |
| Import/export formats and scopes | [Database](docs/architecture/database.md), [Transfer help](docs/help/transfer.md) | 0011, 0048, 0052, 0054, 0055, 0125, 0132, 0137, 0151, 0153, 0154, 0155, 0156, 0157 |
| Tests and verification | [Testing](docs/testing.md) | — |

Every document is indexed in [docs/README.md](docs/README.md), and decision history is in
the [ADR index](docs/decisions/README.md). Do not restate a routed document here; add a
routing row instead.

## Hard boundaries

- `fsrs_core` (shipped by `fsrs-full`) owns FSRS-6 scheduling and optimization. Never
  modify the sibling, never import `learning_api`/`learning_app`, and never reimplement
  FSRS math or planning logic.
- Submit reviews only through `ReviewService`. Never reimplement FSRS math, import
  `fsrs_core._native` or py-fsrs, use `Card.to_dict`/`from_dict`, call
  `Scheduler.reschedule_card`, or bump versions by hand.
- `fsrs_exam_optimizer` may be imported only from `infrastructure/exam_optimizer/`. The
  adapter is read-only; a plan never writes cards, `due`, or review logs.
- Store UTC instants plus the stored `study_day`; never re-derive timezone or day-start
  rules in SQL or the frontend.
- Review logs are append-only. One UnitOfWork per review; card and log commit atomically;
  `Card`, `Preset`, and `UserSettings` versions are compare-and-set locks.
- Notes and cards are separate: deleting a card never deletes its note, deleting a note
  deletes its cards, and v1 deletion is soft. Content edits never touch FSRS state.
- Card generation is template-driven; never branch on the note-type key.
- Every user-owned row and query is `user_id`-scoped. Desired retention is the only
  retention term; card level wins; the chain resolves to one scalar before `ReviewService`. Desktop profiles are separate libraries; never merge, share, or copy them by hand.
- Priority and randomization change order only. Ahead/filtered reviews are real logs,
  excluded from normal allowances at the claim level through `review_session_items`.
- Portable SQLAlchemy types, UTC storage, and reversible migrations only; the schema is a
  public contract. Never store or log plaintext credentials or enable local mode on a
  shared host.
- One error envelope: `{"error": {"code", "message", "details"}}`; never leak SQL/ORM.
  Panels never import another panel, the registry, Dockview, or Tauri; events carry IDs; UI
  uses `var(--token)`; desktop APIs stay behind `src/platform/`.
- The assistant never writes directly: only validated proposals approved by a human in the AI Inbox. Never expose a direct write, delete, scheduling, settings, filesystem, or approval tool (ADR 0059).
- No commits, tags, or pushes unless asked; never rewrite existing history.

Full invariants: [Domain model §Invariants](docs/architecture/domain-model.md). Scheduling
and storage detail: [Scheduling](docs/architecture/scheduling.md),
[Database](docs/architecture/database.md).

## Sibling dependencies (read-only)

From `apps/api`: `../../../Kuremo/fsrs-full` (`fsrs_core`) and
`../../../fsrs-exam-optimizer` (`fsrs_exam_optimizer`). Reading list and boundaries:
[Overview §Sibling library references](docs/architecture/overview.md).

## Commands

Backend, from `apps/api` (Python 3.11 pinned in `.python-version`, managed with `uv`):

```powershell
uv sync                                       # backend + both editable siblings
uv sync --group build                         # add PyInstaller for the desktop backend
uv run alembic upgrade head                   # create/upgrade data/library.sqlite
uv run alembic downgrade base                 # migration round-trip (then upgrade again)
uv run pytest                                 # full backend suite
uv run pytest tests/test_health.py            # one file
uv run ruff check .
uv run mypy src
uv run uvicorn fsrs_cards_api.main:app --reload --port 8000
# hosted/PostgreSQL work, also from apps/api
uv sync --extra postgres
$env:TEST_POSTGRES_URL = "postgresql+psycopg://user:pass@127.0.0.1:5432/fsrs_cards_test"
uv run pytest tests/integration/postgres
python ../../scripts/prepare_deploy_context.py      # stage Docker build context
docker compose -f ../../deploy/docker-compose.yml up --build -d
```

Root orchestration (`pnpm`; pnpm 10 is required because Node 26 does not bundle Corepack):

```powershell
pnpm install
pnpm ci:backend         # local PR gate: ruff + mypy + pytest
pnpm ci:frontend        # local PR gate: client/workbench typecheck + tests + build
pnpm ci:postgres        # gated PostgreSQL suite; needs TEST_POSTGRES_URL
pnpm api:dev            # alembic upgrade head, then uvicorn on 127.0.0.1:8000
pnpm openapi:export     # write docs/contracts/openapi.v1.json
pnpm client:generate    # openapi-typescript -> generated schema.d.ts
pnpm client:typecheck
pnpm client:test
pnpm workbench:dev      # Vite on 127.0.0.1:5173, /api proxied to 8000
pnpm workbench:test     # Vitest
pnpm workbench:typecheck
pnpm workbench:build
pnpm workbench:e2e      # Playwright local-mode flows; install Chromium once
pnpm workbench:e2e:auth # Playwright hosted register/login
pnpm desktop:dev        # Tauri window (starts the workbench dev server; API first)
pnpm desktop:check      # cargo check
pnpm desktop:build      # tauri build --no-bundle (compile check only)
pnpm desktop:backend:build  # PyInstaller one-dir backend
pnpm desktop:smoke      # frozen backend: readiness, token, schema, shutdown
pnpm desktop:bundle     # workbench + backend + unsigned per-user NSIS installer
```

Contract change order: edit the API → `pnpm openapi:export` → `pnpm client:generate` →
`pnpm client:typecheck` → `pnpm client:test`. A backend test fails when the committed
snapshot is stale. Never hand-edit `packages/api-client/src/generated/schema.d.ts`.
Hosted environment variables, E2E ports, and Chromium installation are in
[Testing](docs/testing.md) and [`deploy/README.md`](deploy/README.md).

## Repository layout

```text
apps/api/          FastAPI backend
  src/fsrs_cards_api/  main.py, app_factory.py, desktop.py, composition.py
    shared/            dependencies, error envelope, HTTPBearer principal
    infrastructure/    database; fsrs_adapter; exam_optimizer; content/session/review/
                       statistics/import_export/assistant/retrieval; identity; backups
    modules/           health, identity, maintenance, content, sessions, reviews,
                       statistics, simulation, import_export, assistant, retrieval, bridge
  migrations/          Alembic migrations
  scripts/             OpenAPI export, admin, embedding model, MCP bridge, deploy
  tests/               unit/integration/architecture/postgres
apps/workbench/    React/Vite/Dockview workbench
  src/app/           composition, auth gate/login, services
  src/shell/         Workbench, panel registry, events, layout, activity bar, sidebar
  src/noteEditor/    shared NoteEditor (Notes panel + browser embedded editor)
  src/panels/        one directory per panel
  src/platform/      browser/Tauri adapters, backend resolution, session/backup restore
  public/            popout.html; src/styles/ holds tokens.css (authoritative)
apps/desktop/      thin Tauri 2 shell (backend spec, src-tauri, icons)
packages/api-client/ generated OpenAPI types + hand-written client
docs/              governance, brief, architecture, ADRs, contracts, roadmap, help
scripts/           export_openapi.py, desktop build/smoke, deploy staging
```

Create feature module directories only in the slice that uses them; avoid speculative
boilerplate.

## Target architecture

One React workbench (browser and Tauri), one FastAPI backend, one database, with
`fsrs_core` and `fsrs_exam_optimizer` linked as libraries. No microservices, no second UI, no
background worker until a feature needs one, and no ADR-free architecture change. Modules
talk through typed interfaces, never each other's tables. The Tauri shell is thin: it
supervises the bundled PyInstaller backend and exposes its loopback URL plus a per-launch
token; no scheduling or content logic moves into Rust. Details:
[Overview](docs/architecture/overview.md), [Workbench](docs/architecture/workbench.md).

## Verification gate

A workstream runs the scoped checks for its owned paths
([Ownership](docs/tasks/ownership.md#scoped-verification-matrix)). `pnpm ci:backend` and
`pnpm ci:frontend` are the integration gate; the full release sequence — migration round-trip,
desktop build/smoke/bundle, both E2E suites, Rust tests — is in [Slice roadmap](docs/tasks/slice-roadmap.md).
After documentation changes run `uv run pytest tests/architecture/test_documentation.py -q`
from `apps/api`. Report what was tested and what remains unimplemented.

## Documentation and repository practice

- [SDLC governance](docs/SDLC-GOVERNANCE.md) is process authority. The [product
  brief](docs/product/PROJECT_BRIEF.md) is canonical for requirements; accepted ADRs are
  not re-litigated; a correction is a new ADR.
- This file is capped at 200 lines. Task-specific behavior belongs in the owning
  `docs/architecture/*.md` plus a routing row. Adding, moving, or deleting a document
  requires front matter and `pnpm docs:generate`; a new ADR is picked up by the generator.
  Update architecture docs when a contract or invariant changes, and the roadmap every
  slice. A `.fszc` change updates the **WebScrapBook UWorld Qbank package** in
  `Wscrap_Editor/uworld-fsrs-cards-export`; the documentation test enforces the gates.
- Dialogs carry no Help button: use `HelpButton` (`?`), which emits `status.hint` and opens
  `docs/help/<topic>.md`.
- Runtime artifacts (`__pycache__`, `.venv`, `node_modules`, `dist`, caches, `data/`) are
  not source. Lockfiles are committed and updated only by the package managers.
- Keep agent context lean: cap command results at ~40 lines with `rg`/`head`/`tail`, use `Read` with offset/limit, never re-read files already in context, and check the exit code when piping so failures stay visible. The `/context` total is cumulative; docs do not shrink an active session.
