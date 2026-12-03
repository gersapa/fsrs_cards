---
title: "0234 — Local-only Pronunciation Helper in Review"
summary: "Review can speak a word or selection through a pinned Piper voice and the API's existing ONNX Runtime, with profile-local preferences and no database change."
status: "Accepted"
date: "2026-12-02"
---

# 0234 — Local-only Pronunciation Helper in Review

- **Status:** Accepted
- **Date:** 2026-12-02
- **Related:** ADR 0003 (portable storage), ADR 0051 (audio placeholders), ADR 0129
  (media playback), ADR 0118 (desktop-local profiles)

## Context

Review renders sanitized card text but has no speech capability; the card-actions menu's
audio entries are deliberate placeholders (ADR 0051). Learners reading medical or
language cards want to hear a word without leaving Review. The request is a per-profile
helper: enable it in Settings, choose a language, then Ctrl/Cmd+double-click a word or
select text and choose **Pronounce**. It must stay local and work offline after setup.

The spike compared local engines on Windows 11 / Python 3.11:

- sherpa-onnx 2.0.3 wheels no longer expose the espeak-ng frontend Piper voices need.
- sherpa-onnx 1.13.8 works alone but bundles ONNX Runtime 1.17; in the application's
  process it collides with the DirectML `onnxruntime` 1.30 package and segfaults.
- `piper-tts` 1.8 uses the application's existing `onnxruntime`, ships its own espeak-ng
  bridge and data, and synthesizes an English term in about 60–100 ms after a warm model
  load. Its cold load is about 3.9 s once per process.

## Decision

1. Add a read-only `pronunciation` bounded context. `GET /v1/pronunciation/status` lists
   installed voices without importing the speech runtime; `POST /v1/pronunciation` returns
   `audio/wav`. Neither route reads or writes cards, reviews, or settings.
2. Use `piper-tts==1.8.0` with the application's ONNX Runtime and a single English voice,
   LibriTTS-R medium (CC BY 4.0), selecting speaker 300 from the multi-speaker model. The
   voice is installed by an explicit, checksum-verified
   `scripts/download_pronunciation_voice.py`; the app makes no network request at runtime.
   Voice folders live under the shared desktop `models/pronunciation` directory and
   contain `voice.json`, the model, its config, and espeak data.
3. Keep enable/language/voice/speed and a 0–5000 ms pre-playback pause profile-local in
   `profileStorage()`, beside the Review Theater preferences. Speed and the pause are
   applied client-side; the pause is measured from the gesture, so a slow synthesis starts
   as soon as it is ready. There is no table, migration, or `user_settings.version` change;
   the OpenAPI snapshot and generated client do change.
4. In Review, Ctrl/Cmd+double-click speaks the word under the pointer, and the selection
   context menu adds **Pronounce**. Text is normalized and capped at 500 code points.
   Links, inputs, and media keep their native behavior; Ctrl+click on a link is suppressed
   while the helper is enabled so the double-click can fire. A pane owns the speech it
   starts, so another pane's card change or unmount does not stop it; a new gesture takes
   over the shared output.
5. Cache generated WAV under `<library>/cache/pronunciation/<user_id>/<voice>/`, keyed by
   the voice version (including the selected speaker) and the normalized text, with a
   25 MB / 400-file best-effort cap. Backups snapshot only SQLite and media companions, and
   profile deletion removes the profile folder, so the cache needs no backup or export
   path. Warm the model in the background on the first status request to hide the cold
   load.
6. Ship Review only in this slice. Browse previews and the note editor are follow-ups.

## Why

- **No second runtime.** Reusing the existing ONNX Runtime avoids a duplicate 17 MB DLL
  and the DLL-search collision that made sherpa-onnx 1.13.8 unusable in-process.
- **Local by construction.** One explicit download step, then synthesis is entirely on
  device; the API never calls a speech service.
- **Right scope.** Preferences are device-dependent, so profile-local storage is honest
  and needs no schema change; the feature is presentational and never touches scheduling.
- **Reversible.** Removing the voice folder disables the feature and reports why; deleting
  the cache costs nothing but regenerated audio.

## Consequences

- The desktop bundle grows by the Piper bridge and its espeak data; an installed app adds
  about 93 MB per English voice. The installer stays free of voices.
- Piper's espeak-ng bridge and bundled data are GPL-3.0; the voice model is CC BY 4.0.
  The app distributes the Piper runtime, not the voice. Third-party notices and the
  licence link are recorded in the download script and help.
- The first status request starts a background model load; the first spoken word after a
  cold start can still wait for it. Subsequent words are fast and cached.
- TTS is not a pronunciation dictionary; ambiguous terms and abbreviations can be
  mispronounced. A per-selection language menu and a phonetics fallback are follow-ups.
- The feature is desktop-first today. In a hosted web build the server needs the voice and
  CPU budget; the API contract is already server-side and unchanged.
