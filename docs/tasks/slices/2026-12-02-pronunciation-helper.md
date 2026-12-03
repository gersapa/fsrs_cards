---
title: "Local pronunciation helper in Review"
summary: "Review speaks a word or selection through a pinned Piper voice on the existing ONNX Runtime, with profile-local settings and a disposable audio cache."
status: "Delivered"
date: "2026-12-02"
adrs: "0234"
---

# Local pronunciation helper in Review

## Objective

Let a learner hear a word or phrase while reviewing, using a local model and no network
request at runtime. The helper is enabled per profile, remembers a language, voice, and
speed, and responds to Ctrl/Cmd+double-click on a word or **Pronounce** on a selection
context menu. Audio generation must not touch cards, notes, reviews, or scheduling.

## Changes

- **Backend module:** `modules/pronunciation` owns status, text normalization, validation,
  cache-first synthesis, and error mapping. `infrastructure/pronunciation` discovers voice
  folders, adapts `piper-tts==1.8.0`, and stores generated WAV files.
- **Contract:** `GET /v1/pronunciation/status` lists installed voices without importing
  the runtime; `POST /v1/pronunciation` returns `audio/wav`. Both are user-scoped and
  return the standard error envelope. The OpenAPI snapshot and generated client changed.
- **Runtime:** Piper reuses the application's ONNX Runtime. The spike rejected
  sherpa-onnx: 2.0.3 dropped the espeak frontend, while 1.13.8 bundles ONNX Runtime 1.17
  and collides with the DirectML runtime in-process. Piper's bridge and data are collected
  into the frozen backend.
- **Voice provisioning:** `scripts/download_pronunciation_voice.py` pins the English
  LibriTTS-R medium voice (CC BY 4.0) and speaker 300, verifies the archive, writes
  `voice.json`, and installs under the shared desktop `models/pronunciation` folder. No
  runtime download.
- **Settings:** a Study-category section enables the helper, selects language and voice,
  sets 0.5–2.0× speed and a 0–5000 ms pre-playback pause, shows availability, and tests the
  voice. Preferences are profile-local in `profileStorage()`; there is no table or
  migration.
- **Review:** Ctrl/Cmd+double-click speaks the word under the pointer; a selection menu
  adds **Pronounce**. Links, inputs, choices, and media controls are excluded, and
  Ctrl/Cmd-click on links is suppressed while the helper is enabled. Escape or the next
  card stops the playback a pane started; another pane's gesture takes over. One shell
  playback singleton serves every pane.
- **Cache:** `<library>/cache/pronunciation/<user_id>/<voice>/` keyed by the voice version
  (including the selected speaker) and the normalized text, with a 25 MB / 400-file
  best-effort cap. Backups never include it; deleting a profile removes the folder.
- **Warm-up:** the first status request loads the voice on a background thread, so the
  cold ~3.9 s model load is usually hidden; cached words play immediately.
- **Docs:** ADR 0234, architecture note, Pronunciation, Review, and Settings help, roadmap
  and slice record.

## Verification

- `uv run pytest` — full backend suite passes.
- `uv run ruff check .` and `uv run mypy src` — pass (268 files).
- `pnpm openapi:export`, `pnpm client:generate`, `pnpm client:typecheck`,
  `pnpm client:test` — pass.
- `pnpm workbench:typecheck`, `pnpm workbench:test`, `pnpm workbench:build` — pass.
- Real voice check: status reports `available: true`; first synthesis after warm-up is
  about 60–100 ms, a cache hit about 1 ms.
- `python scripts/build_desktop_backend.py` and
  `FSRS_SMOKE_PRONUNCIATION_DIR=<voice root> python scripts/smoke_desktop_backend.py` —
  the frozen backend serves status and a valid RIFF WAV.
- `pnpm docs:generate`, `pnpm docs:check`, and the documentation tests — pass.

## Not in this slice

- No Browse preview, Quick Search, or note-editor gestures.
- No in-app voice downloader; setup is the explicit script.
- Only English is pinned; the catalog and contract are language-generic.
- No per-selection language submenu, IPA fallback, or dedicated keyboard shortcut.
- No Playwright pronunciation spec; gestures are covered by the workbench build and the
  backend/frontend unit and integration suites.
