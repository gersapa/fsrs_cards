---
title: "Integration and release gate"
summary: "Final gates for the workstream, E2E, documentation, panel, and god-file program, including the serial-run outcome and the stale auth spec fix."
status: "Delivered"
date: "2026-11-13"
schema: "42"
---

# Integration and release gate

## Outcome

The workstream/E2E/documentation/panel/god-file program is complete. The release gate
passed at the integration level:

- Backend: `pnpm ci:backend` — 988 passed, 7 skipped, ruff and mypy clean.
- Frontend: `pnpm ci:frontend` — 47 client tests, 859 workbench tests, typecheck, and build.
- Migrations: disposable SQLite round-trip (`downgrade base` then `upgrade head`) passed.
- Contract: `openapi:export`, `client:generate`, `client:typecheck`, 47 client tests, and an
  empty contract diff.
- E2E at four workers: **281/281 in 10m 20s** on the final run (earlier runs 8m 41s–8m 44s);
  no retries were used.
- E2E smoke subset: 4/4 in 52s.
- Hosted auth E2E: 1/1. The spec still referenced the former "Library" activity and the
  duplicated "Hosted library" text; it now opens the Note Editor shortcut and scopes the
  badge to the banner.
- Rust: `cargo test` 21/21. The frozen backend builds and `desktop:smoke` reports schema 42.
- `pnpm desktop:check` passed in 3m 44s using an isolated `CARGO_TARGET_DIR`; the default
  target directory was held by a running desktop dev instance (`fsrs-cards-desktop.exe` and
  its staged backend), which is a file lock, not a compile error.

## Serial-suite finding

A one-worker full-suite run passed 277/281 in 33m 24s. The four failures all passed in
isolation and in the four-worker gate:

- `browse-menu.spec.ts:257` — `Last Card` left row 3 unfocused once; the assertion snapshot
  showed unrelated rows in the grid, so the panel's search state had been lost. Not
  reproduced in 13 isolated repetitions, including a 60-card preloaded library.
- `editor-tag-suggestions.spec.ts:25` — `ECONNREFUSED` to the worker API; the worker was
  restarted afterwards with a fresh API and library.
- Two `media.spec.ts` tests — a 60s page-setup timeout and a 120s test timeout late in the
  long serial run.

The worker fixture now writes each API process's stdout, stderr, and exit status to
`test-results/worker-api-<worker>-<port>.log` and prints the URL and log path, so a future
`ECONNREFUSED` carries the server's last output. The serial failures are recorded as
environment/ordering flakes; the four-worker gate is the release criterion.

## Evidence

- `apps/workbench/e2e/fixtures/workerApi.ts`: persistent per-worker API logs.
- `apps/workbench/e2e-auth/auth.spec.ts`: current Note Editor flow and scoped hosted badge.
- `scripts/smoke_desktop_backend.py`: schema version read from `schema.py` (42).
- No schema, API, or runtime behavior change.
