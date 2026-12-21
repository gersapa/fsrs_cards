# CLAUDE.md

Always-on operating guide: repository identity, document routing, hard boundaries, commands,
layout, and the verification gate. Task-specific behavior lives in [docs/](docs/README.md);
read the owning document before changing a subject.

## What this repository is

`fsrs_cards` is a local-first, card-only spaced-repetition application. It keeps Anki's
note/card separation, uses `fsrs-full` (import package `fsrs_core`) as the authoritative
FSRS-6 scheduler and preset optimizer, and has a read-only `revision_planner` adapter.
The desktop UI is a VS Code-like React workbench shared with a future webapp; the backend is a
FastAPI modular monolith over a portable SQLite library pair (PostgreSQL when hosted).

This is a fresh repository: do not import or copy code from the sibling `learning-app`;
reuse its proven patterns only. Current state is in the [roadmap](docs/tasks/slice-roadmap.md);
completed slices are in the [delivery log](docs/tasks/delivered-log.md) and [archive](docs/archive/slice-roadmap-archive.md);
schema versions are in [Database](docs/architecture/database.md) and decisions in the [ADR index](docs/decisions/README.md).

## Read before you work

Read this file, then only the section that governs the task: the current-work section of
the [roadmap](docs/tasks/slice-roadmap.md), the matching workstream in
[Ownership](docs/tasks/ownership.md), and the relevant part of [SDLC governance](docs/SDLC-GOVERNANCE.md).
Never load those documents end to end. Then route by task:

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
- `revision_planner` (distribution `revision-planner`) is imported only from
  `infrastructure/exam_optimizer/`, and every forecast stays read-only: never write cards,
  `due`, review logs, presets, or sessions (ADR 0225). The Revision Scheduler is still a
  placeholder.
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

`fsrs-full` (`fsrs_core`) and `fsrs-exam-optimizer` (package `revision_planner`) are editable path
dependencies from
`apps/api`; never edit them. Paths and reading list:
[Overview §Sibling library references](docs/architecture/overview.md).

## Commands

Everyday loop, from `apps/api` (Python 3.11, managed with `uv`):

```powershell
uv sync                                   # backend + both editable siblings
uv run pytest                             # full backend suite
uv run pytest tests/test_health.py        # one file
uv run ruff check .
uv run mypy src
uv run uvicorn fsrs_cards_api.main:app --reload --port 8000
```

From the repository root:

```powershell
pnpm install
pnpm ci:backend         # local PR gate: ruff + mypy + pytest
pnpm ci:frontend        # local PR gate: typecheck + tests + build
pnpm api:dev            # alembic upgrade head, then uvicorn on an allocated port
pnpm workbench:dev      # Vite on an allocated port, /api proxied to the dev API
```

Full reference — migrations, PostgreSQL, deployment, E2E, desktop build/smoke/bundle:
[Testing §Command reference](docs/testing.md#command-reference).

Contract change order: edit the API → `pnpm openapi:export` → `pnpm client:generate` →
`pnpm client:typecheck` → `pnpm client:test`. A backend test fails when the committed
snapshot is stale; never hand-edit `generated/schema.d.ts`. Details:
[Testing §Contract changes](docs/testing.md#contract-changes).

## Repository layout

```text
apps/api/          FastAPI backend (src/fsrs_cards_api, migrations, scripts, tests)
apps/workbench/    React/Vite/Dockview workbench (app, shell, noteEditor, panels, platform)
apps/desktop/      thin Tauri 2 shell (backend spec, src-tauri, icons)
packages/api-client/ generated OpenAPI types + hand-written client
docs/              governance, brief, architecture, ADRs, contracts, roadmap, help
scripts/           export_openapi.py, desktop build/smoke, deploy staging
```

Create feature module directories only in the slice that uses them; avoid speculative
boilerplate.

## Target architecture

One workbench, one FastAPI backend, one database, with `fsrs_core` and
`revision_planner` as libraries. No microservices, second UI, or ADR-free architecture
change; modules use typed interfaces, never each other's tables; the Tauri shell stays thin.
Details: [Overview](docs/architecture/overview.md), [Workbench](docs/architecture/workbench.md).

## Verification gate

Run the scoped checks for your owned paths
([Ownership §Scoped verification matrix](docs/tasks/ownership.md#scoped-verification-matrix));
`pnpm ci:backend` and `pnpm ci:frontend` are the integration gate. The release sequence is in
[Slice roadmap §Full baseline](docs/tasks/slice-roadmap.md#full-baseline-ci-nightly-release).
After documentation changes run `uv run pytest tests/architecture/test_documentation.py -q`
from `apps/api`. Report what was tested and what remains unimplemented.

### Pyright LSP (code intelligence only)

Pyright is a development aid for navigation, references, and type information; mypy
remains the authoritative type-check and CI gate. Install it outside the project
(`uv tool install pyright`), never as a project or CI dependency. The root
`pyrightconfig.json` points it at `apps/api/.venv`; restart Claude Code after installing.
Never change working code to silence Pyright-only diagnostics, and prefer LSP operations
over broad repository searches.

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
- Archived documents under `docs/archive/` are read only when tracing history; they are
  excluded from the default read set. Completed point-in-time records move there.
- Runtime artifacts (`__pycache__`, `.venv`, `node_modules`, `dist`, caches, `data/`) are
  not source. Lockfiles are committed and updated only by the package managers.

## Context budget

- Read a section, not a document: `rg` first, then `Read` with offset/limit; never read a
  `docs/` file over ~20 KB end to end. Delivered history is in the
  [archive](docs/archive/slice-roadmap-archive.md).
- Run one combined gate; cap output with `head`/`tail`, keep the exit code visible.
- `bashOutputMaxChars` caps inline Bash/PowerShell output; `.claude/hooks/guard-bash-output.mjs`
  denies unpiped bulk commands (`cat`, bare `git log`/`git diff`, `pytest`/`pnpm` gates, `ls -R`, broad `rg`); use the piped form it suggests.
- Batch independent tool calls, and send broad searches and log triage to a subagent.
- Start a fresh session or `/clear` per slice; don't resume a session above ~200k tokens.
  Every turn re-reads the conversation; write the handoff before clearing.

## Compact Instructions

When compacting, preserve:

- The current slice objective and acceptance criteria, plus the next concrete step.
- Architectural decisions and their ADRs, schema/migration numbers, and contract changes.
- Modified files, relevant function names, interfaces, and integration requirements.
- Unresolved bugs, risks, and outstanding tasks.
- Test commands and results, including what remains unrun or unverified.
- User decisions and preferences that shaped the work.

Deprioritize redundant file contents, superseded attempts, verbose logs, completed searches,
and repeated explanations. Keep the hard boundaries if they shaped the work.
