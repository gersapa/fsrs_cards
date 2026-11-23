---
title: "0022 — Desktop backend sidecar and Windows installer"
summary: "ADR 0010 is provisional and defers installers, production transport, and the backend packaging decision. A packaged Tauri build has no Vite proxy, so it cannot…"
status: "Accepted"
date: "2026-10-31"
---

# 0022 — Desktop backend sidecar and Windows installer

- **Status:** Accepted
- **Date:** 2026-10-31
- **Amended by:** ADR 0172 (exam planning retired)

## Context

ADR 0010 is provisional and defers installers, production transport, and the backend
packaging decision. A packaged Tauri build has no Vite proxy, so it cannot reach `/api`.
Python is required for `fsrs_core` and `exam_revision`, so the installer must carry or launch
a Python backend. The delivery mechanism must be settled before distribution.

## Decision

- **Backend distribution:** ship a PyInstaller 6 **one-dir** tree as a Tauri bundle resource
  (`backend-dist/`) and launch it from Rust with `std::process::Command`. No
  `tauri-plugin-shell`, `externalBin`, or embedded interpreter.
- **Rejected alternatives:** a one-file `externalBin` extracts to a temp directory on every
  launch, starts slower, and is more likely to trigger AV heuristics; an embedded Python
  runtime requires bespoke interpreter, DLL, and `sys.path` staging for both sibling
  packages.
- **Port and handshake:** the sidecar binds `127.0.0.1:0`, then prints a single
  `{"event":"ready","port":N}` line on stdout; Rust reads it with a timeout. No
  bind-after-free port race.
- **Lifecycle:** Rust holds the child's stdin pipe; the sidecar exits when stdin reaches EOF.
  Rust also kills the child on `RunEvent::Exit`, waits briefly, then force-kills.
  `tauri-plugin-single-instance` focuses the existing window and prevents two sidecars from
  using one library.
- **Runtime configuration:** a Tauri command reports the base URL, token, paths, and startup
  state. The workbench resolves it asynchronously and shows a boot screen. The browser and
  Vite dev flow keep `/api` and the existing proxy; no port is baked into the frontend.
- **Transport and security:** the WebView fetches the loopback API directly. CORS allows the
  Tauri origins (`http://tauri.localhost`, `https://tauri.localhost`, `tauri://localhost`),
  and a production CSP allows only self assets plus `http://127.0.0.1:*` and Tauri IPC.
  Rust generates a random 64-hex-character token per launch and passes it to the sidecar
  and WebView; in
  `AUTH_MODE=local` a configured `FSRS_API_TOKEN` makes business endpoints require that
  bearer token. `/health` stays unauthenticated and `AUTH_MODE=bearer` is unchanged.
- **Data and migrations:** the library lives in the Tauri local app-data directory
  (`%LOCALAPPDATA%\app.fsrscards.workbench\library\library.sqlite` on Windows), not the
  install directory. The sidecar runs Alembic in-process before serving, refuses a library
  whose `library_meta.schema_version` is newer than the app supports, reports failures
  without deleting data, and checkpoints WAL on clean shutdown.
- **Build and platform:** PyInstaller builds in a uv `build` dependency group from a spec that
  bundles migrations and `tzdata`. Tauri bundles an unsigned per-user NSIS installer for
  Windows 10/11 x64. Icons are generated from a placeholder source. macOS/Linux, MSI, code
  signing, auto-update, an open-library UI, and a backup UI are deferred.

## Consequences

- The installer is larger and first launch is slower because it creates and migrates the
  library; later launches skip migrations.
- Unsigned builds trigger SmartScreen and may be flagged by antivirus; signing is future
  work.
- Direct fetch depends on the WebView sending a Tauri origin that CORS recognizes. Windows
  uses `http://tauri.localhost`; other platforms must be verified when packaging expands.
- PyInstaller sibling-package analysis and the exact resource layout are build-time risks;
  a frozen smoke script gates the build.
- Hosted identity (registration/login and token expiry) remains a separate slice governed by
  ADR 0023.
