---
title: "0139 — E2E worker isolation"
summary: "The Playwright suite shared one temporary library, one API server, and one worker. Several specs depended on file order: they reset a shared Browser editor…"
status: "Accepted"
date: "2026-11-13"
---

# 0139 — E2E worker isolation

- **Status:** Accepted
- **Date:** 2026-11-13
- **Related:** ADR 0138 (workstream parallel delivery)

## Context

The Playwright suite shared one temporary library, one API server, and one worker.
Several specs depended on file order: they reset a shared Browser editor setting, ended a
session left by an earlier spec, and two `zz-` specs had to run last because they edited the
shared Basic and Multiple Choice note types. A single spec could not be trusted alone, so
every session ran the whole suite.

ADR 0138 allows independent workstreams. A trustworthy, parallel E2E gate is part of
making that policy effective rather than a separate convenience.

## Decision

- Each Playwright worker starts its own API process, free port, and temporary
  `DATABASE_URL`/`LIBRARY_PATH` in `apps/workbench/e2e/fixtures/workerApi.ts`. The fixture
  runs Alembic once, spawns uvicorn with `APP_ENV=test` and CORS for the Vite origin, waits
  for `/health`, and kills the process tree and deletes the directory on teardown.
- The browser resolves its API base through a DEV-only loopback override in
  `src/platform/browser.ts`, injected by `context.addInitScript` before the app loads. The
  override is guarded by `import.meta.env.DEV`; the production bundle contains no
  `__FSRS_API_BASE__` reference and keeps the same-origin `/api` base.
- Specs import `test`/`expect` from `e2e/fixtures/test.ts`. The built-in `request` fixture is
  overridden with a **fresh** API request context per test against the worker API. A context
  reused across long UI gaps can hold a keep-alive socket uvicorn has already closed, which
  produced intermittent `ECONNRESET` failures.
- The fixture resets the Browser editor setting and ends active sessions before every test.
  Specs seed their own decks, notes, media, and settings; note-type specs clone their own
  Basic/Multiple Choice types instead of editing the shared defaults.
- `shell.spec.ts` and `browse.spec.ts` are split into topic files. The suite is 281 tests in
  54 files. Each test is tagged `@smoke` only where it is part of the small fast subset.
- The main config uses `fullyParallel: true`, one API per worker, local workers `"50%"`,
  CI workers `4`, CI retries `1`, and a 60-second test timeout. A shared Vite dev server
  serves every worker; `E2E_WEB_PORT` moves it.
- The four-worker run of the 281-test suite completes in **8m 41s**; the one-worker serial
  gate completes in **24m 40s**, about 2.8× slower. Both are green before a release.

## Consequences

- A spec can be run alone and trusted; a workstream no longer needs the whole suite to
  verify a change. The full four-worker suite is about 2.8× faster than the serial run.
- Each worker holds an API process and a temporary library, so a four-worker run uses more
  memory than one shared API. That cost is bounded by the worker count and is smaller than
  the serial suite's wall-clock cost.
- The DEV-only override is a product-code seam for tests. It is compiled out of production
  and covered by `tests/browserBackend.test.ts`.
- The per-test request context adds a small setup cost but removes a real keep-alive flake.
- The hosted auth suite keeps its own temporary database and one worker; it is not part of
  this isolation change.
