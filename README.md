# FSRS Cards

A local-first, card-only spaced-repetition application. It keeps Anki's note/card
separation and adds exam-date-driven planning from the `exam_revision` library, plus
multiple-choice cards whose option positions are reshuffled on every repetition.

The desktop UI is a VS Code-like workbench: activity bar, contextual sidebar, tabs,
dockable panels, and a command palette. The same React workbench is intended to ship as
a webapp later; the backend is a FastAPI modular monolith with a portable SQLite library
file.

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

## Layout

- `apps/api` — FastAPI backend, SQLAlchemy Core, Alembic migrations.
- `apps/workbench` — React + Vite + Dockview workbench.
- `apps/desktop` — thin Tauri 2 shell.
- `packages/api-client` — generated OpenAPI types and typed client.
- `docs` — product brief, architecture, decisions, and slice roadmap.

See `CLAUDE.md` for the full developer guide.

## Hosted deployment

The same API runs against PostgreSQL with bearer-token authentication:

```powershell
python scripts/prepare_deploy_context.py
cd deploy
Copy-Item .env.example .env   # set POSTGRES_PASSWORD and CORS_ORIGINS
docker compose up --build -d
```

See `deploy/README.md` for token creation, configuration, backups, and the PostgreSQL
test suite.
