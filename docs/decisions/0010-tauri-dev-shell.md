---
title: "0010 — Tauri dev shell and deferred packaging"
summary: "The desktop application needs a native window without duplicating the web UI. Python is required for fsrs-core and exam_revision, so a packaged app must…"
status: "Accepted"
date: "2026-10-31"
---

# 0010 — Tauri dev shell and deferred packaging

- **Status:** Accepted (provisional)
- **Date:** 2026-10-31
- **Amended by:** ADR 0172 (exam planning retired)

## Context

The desktop application needs a native window without duplicating the web UI. Python is
required for fsrs-core and exam_revision, so a packaged app must eventually bundle or
launch a Python backend.

## Decision

- Tauri 2 hosts the same workbench; Rust contains only plugin initialization and window
  configuration.
- Development runs `uvicorn` on `127.0.0.1:8000` and Vite on `127.0.0.1:5173`; Tauri
  loads the Vite dev URL. The browser and Tauri both use `/api`, proxied by Vite in dev.
- Capabilities are minimal: core, dialog, notification, opener. No filesystem or shell
  permissions.
- `bundle.active` is false. Installers, code signing, CSP/CORS hardening, production API
  origin, detachable windows, and a PyInstaller sidecar are deferred.
- Desktop-specific APIs stay behind `src/platform/` adapters; panels never import Tauri.

## Consequences

- A packaged build cannot reach the API yet because there is no dev proxy. This is a known
  blocker for the packaging slice, not a scaffold bug.
- `cargo check` and `tauri dev` are the desktop verification steps; Playwright cannot
  drive WebView2.
- The sidecar decision must be made before distribution.
