---
title: "0001 — Repository, stack, and monorepo layout"
summary: "fsrs_cards is a greenfield, PC-first application that must share a React workbench with a future webapp and integrate two Python sibling libraries. The proven…"
status: "Accepted"
date: "2026-10-31"
---

# 0001 — Repository, stack, and monorepo layout

- **Status:** Accepted
- **Date:** 2026-10-31
- **Amended by:** ADR 0172 (exam planning retired)

## Context

`fsrs_cards` is a greenfield, PC-first application that must share a React workbench with
a future webapp and integrate two Python sibling libraries. The proven `learning-app`
stack is available as a reference, but its code is not reused.

## Decision

- This repository is its own git repository at `D:\_Projects\fsrs_cards`.
- One pnpm workspace: `apps/api`, `apps/workbench`, `apps/desktop`, `packages/api-client`.
- Backend: Python 3.11 pinned with `uv`, FastAPI, Pydantic v2, SQLAlchemy 2 Core, Alembic.
- Frontend: React 19, Vite, TypeScript, Dockview, Zod, CSS Modules.
- Desktop: thin Tauri 2 shell; the web workbench is the only UI implementation.
- SQLite is the v1 database; PostgreSQL is the target for the hosted webapp.
- `fsrs-core` and `exam_revision` are editable path dependencies, never modified here.

## Consequences

- Backend and frontend installs are independent (`uv sync`, `pnpm install`).
- The repository cannot run without the two sibling checkouts at
  `..\..\..\Kuremo\fsrs-core` and `..\..\..\Kuremo\exam_revision` from `apps/api`.
- A single workbench serves both desktop and web, so desktop-only behavior must stay
  behind platform adapters.
- No microservices, no second UI implementation, no reimplementation of FSRS.
