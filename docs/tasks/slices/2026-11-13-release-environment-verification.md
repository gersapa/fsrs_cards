---
title: "Release environment verification"
summary: "Installer and WebView2 restore drill results, the first real GitHub Actions runs, and the two platform defects they exposed and fixed."
status: "Delivered"
date: "2026-11-13"
schema: "42"
---

# Release environment verification

## Outcome

The three environment-dependent checks left after Phase 7 are complete. The four-worker
local gate, backend, frontend, migration, and contract checks were already green.

## Installer and packaged drill

- `pnpm desktop:bundle` produced `FSRS Cards_0.1.0_x64-setup.exe`, 46,760,681 bytes
  (44.59 MiB), SHA-256
  `f052566a47615e8347f58c6b20b7613bb6ed3159b8801c0e157b4b388d282d60`, Authenticode
  `NotSigned` as expected.
- The existing 0.1.0 install was uninstalled silently (`/S`); its directory, registry key,
  and Start Menu shortcut were removed and the app data was kept. The new bundle installed
  per-user with the registry entry, shortcut, and 1,159 staged backend files. The **new**
  build's uninstaller was also exercised and removed the same artifacts, then the build was
  reinstalled so the machine keeps a working installation.
- Launch checks used the active profile at
  `%LOCALAPPDATA%\app.fsrscards.workbench`: schema 42, `fsrs_core` 0.3.0,
  `exam_revision` 0.2.0. A second launch exited and only one desktop process remained
  (single-instance guard). Closing the window stopped the desktop and sidecar processes and
  checkpointed the WAL. Killing the process tree left no orphan `fsrs-cards-api.exe`, and a
  relaunch succeeded.
- WebView2 debugging used
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`; Playwright
  `chromium.connectOverCDP` drove the installed app.
- Snapshot restore: a snapshot was taken, a later note was created, and restoring the
  snapshot removed that note while a `Before restore` backup appeared.
- Corrupted restore: a valid backup passed validation and opened the confirm dialog; the
  file was then overwritten with garbage and confirmed. The restore failed, the app offered
  `Reload app`, the sidecar restarted, and the current library still returned the
  pre-snapshot note.
- The app data directory was copied before the drill (11,062 files, 4,674,527,922 bytes) and
  restored afterwards with the same count and size; `profiles.json` hashes match.

## GitHub Actions

- The first real runs exposed a pre-existing input mismatch: `ci.yml` pinned
  `FSRS_FULL_REF` to `790cb53` (fsrs-full 0.2.0), but the committed `uv.lock` records
  fsrs-full 0.3.0 from the pushed `feat/planning-math-primitives` branch (`6c2670a`), so
  `uv lock --check` failed. The repository variable now points at `6c2670a`.
- The next run exposed a platform-dependent test fixture: `test_fszc.py` used `..\evil`,
  which `zipfile` normalizes to `../evil` only on Windows, so Linux reached the backslash
  check instead of the unsafe-path check. The fixture now uses portable `../evil`.
- `ci.yml` on `e38c3e9`: Backend (SQLite) pass (8m 07s), Backend (PostgreSQL) pass
  (1m 27s), Frontend pass (1m 14s).
  - https://github.com/gersapa/fsrs_cards/actions/runs/43510053299
- Final `ci.yml` run on `64b6681`: Backend (SQLite) pass (8m 28s), Backend (PostgreSQL)
  pass (1m 32s), Frontend pass (1m 15s).
  - https://github.com/gersapa/fsrs_cards/actions/runs/43511754754
- The E2E workflow was dispatched on the branch and passed on Ubuntu:
  - https://github.com/gersapa/fsrs_cards/actions/runs/43509663097
  - Local mode: 280 passed, 1 flaky in 10.8m. The flaky test was
    `browse-interaction.spec.ts:722` (hover preview not visible within 1.5s); it passed on
    the CI retry and is a timing flake, not a product failure.
  - Hosted auth: 1 passed in 10.7s.
  - This run also exercised the POSIX `process.kill(-pid, "SIGTERM")` teardown path.

## Documentation

`docs/testing.md` now records the packaged WebView2 restore drill, including the debugging
environment variable and the corruption-after-confirmation step. No schema, API, or runtime
behavior changed; both code fixes are test/CI configuration only.

## Evidence

- PR: https://github.com/gersapa/fsrs_cards/pull/2
- Installer: `apps/desktop/src-tauri/target/release/bundle/nsis/FSRS Cards_0.1.0_x64-setup.exe`
- Drill screenshots: `%TEMP%\fsrs-drill\screens` (session-local, not committed)
- The reinstall check: uninstall removed the directory and registry key; app data survived;
  reinstall recreated both.
