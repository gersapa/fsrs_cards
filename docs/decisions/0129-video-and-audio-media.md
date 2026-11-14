---
title: "0129 — Video and audio media types"
summary: "ADR 0105 made PNG, JPEG, and WebP images first-class card content and deferred audio and video. ADR 0110 gave the Media Library derived image/audio/video kinds…"
status: "Accepted"
date: "2026-11-12"
---

# 0129 — Video and audio media types

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** 0105 (formats and limits), 0110 (Media Library kinds), 0121 (media links)

## Context

ADR 0105 made PNG, JPEG, and WebP images first-class card content and deferred audio and
video. ADR 0110 gave the Media Library derived `image`/`audio`/`video` kinds and empty
Audio/Video tabs in anticipation. Study cards need short explanation clips and audio, and
the card grammar already has one stable target, `media:<uuid>`.

## Decision

- **Supported types and caps.** Images keep 10 MB (`image/png`, `image/jpeg`,
  `image/webp`). Video is MP4 only, 250 MB (`video/mp4`). Audio is 80 MB and accepts
  `audio/mpeg` (MP3), `audio/wav` (WAV), `audio/mp4` (M4A), `audio/aac` (ADTS AAC),
  `audio/ogg` (Ogg Vorbis/Opus), and `audio/flac` (FLAC). The server reads the bytes into
  memory, so one upload may hold roughly twice its size; the client keeps at most two
  uploads in flight.
- **Content decides the type.** A pure-Python probe validates the signature and extracts
  metadata; the multipart content type is ignored. Images reuse the header parsers. MP4 and
  M4A walk ISO base media boxes (`ftyp`, `moov`, `mvhd`, `trak/tkhd`, `mdia/hdlr`,
  `stsd`) and support `moov` after `mdat`, 64-bit box sizes, and fragmented files. MP3 uses
  Xing/Info frame counts or a CBR estimate after skipping ID3v2; WAV divides the data chunk
  by the byte rate; ADTS walks bounded frames; Ogg reads the last page granule and the
  Vorbis or Opus rate; FLAC reads STREAMINFO. An unknown duration is `NULL`, not an error;
  durations above 24 hours are treated as unknown. A `qt  ` brand, audio-only MP4 with no
  audio track, and zero video dimensions are rejected.
- **Companion schema 5.** `media_files.width`/`height` become nullable (audio has no
  dimensions), `duration_ms` is added, the dimension check becomes "both NULL or both
  positive", and the MIME check lists all ten canonical types. SQLite cannot alter a CHECK
  or drop NOT NULL in place, so versions 2–4 are rebuilt in one `BEGIN IMMEDIATE`
  transaction: rename, create the new table, copy rows (NULL for absent columns and
  duration), drop the old table, recreate the three indexes and the unique key, run
  `integrity_check`, and stamp the version. Hosted PostgreSQL instead drops NOT NULL, adds
  the column, and replaces the dimension/MIME checks. A mixed-version backup merge keeps
  the lower schema marker so the next open rebuilds the merged table.
- **One reference, three players.** `![alt](media:<uuid>)` renders the element chosen by
  the stored kind: `<img>`, `<video controls playsinline preload="metadata">`, or
  `<audio controls preload="metadata">`. Nothing autoplays. `[text](media:<uuid>)` opens
  the existing floating viewer, which shows the same element. The player stops click and
  key events except Escape so the review shortcuts (Space, Enter, 1–4) do not fire while a
  player is focused; the Review panel's typing-target guard also lists `audio` and `video`.
- **Media Library.** Audio rows use the kind icon; video rows generate a first-frame poster
  in the browser (at most two concurrent decodes, only near the viewport) and fall back to
  the video icon. The Audio and Video tabs filter normally, the list and details show
  duration, and dimensions are blank for audio. Hover previews show a video poster or an
  audio icon; the details pane plays both.
- **Editor and import.** The note editor's single "Insert media" control, paste/drop, the
  quick-note window, and the media link picker accept every supported type. Image
  Occlusion stays image-only. `.fszc` may carry video and audio assets under the same
  per-kind caps; its archive and uncompressed limits rise to 1 GiB and 4 GiB so one large
  video fits, and a media batch flushes before a large item is appended.
- **Serving and storage.** `GET /v1/media/{id}/content` serves the canonical MIME type and
  keeps its ETag/304/nosniff cache rules. Playback uses the whole-blob object URL; `Range`
  and `206` are deferred. Blobs stay content-addressed and extension-mapped (`.mp4`,
  `.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.flac`); backups, manifests, portable copies,
  and the Recycle Bin are format-agnostic. The index CSV writes empty dimensions for audio.

Out of scope: other containers (MOV, WebM, MKV), transcoding or codec validation, server
thumbnails, progressive streaming/Range, waveforms, and media bytes in CSV/JSON exports.

## Consequences

- A video or audio file is stored once per user and behaves exactly like an image for
  dedupe, tags, rename, usage, the Recycle Bin, backups, and restore.
- The companion schema is 5; older companions upgrade on open. A newer companion is still
  refused by an older app.
- Large uploads and playback cost memory in both the backend and the WebView; clients
  should keep uploads bounded and expect a heavy video to evict other cached blobs.
- The grammar did not change: existing `media:` references remain valid, and a reference
  renders according to the row's stored kind.
