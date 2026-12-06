---
title: "WebScrapBook UWorld export: .fszc v3 importance handoff"
summary: "The app's .fszc container moves to v3: records carry an importance tier (a/b/c) instead of the retired 1–5 priority. The external WebScrapBook package must emit the new field and accept v2 on read."
status: "Archived"
date: "2026-11-24"
---

# WebScrapBook UWorld export: .fszc v3 importance handoff

- **Archived:** 2026-12-05

## What changed in the app

- `FSZC_FORMAT_VERSION` is now **3**.
- Each UWorld record carries `importance` as an `a`/`b`/`c` tier instead of the
  retired `priority` integer.
- A v2 container is still readable. Its `priority` value is discarded and the record
  resets to tier `c`; the import report counts the reset.
- The embedded note type, fields, tags, qbank/year tags, retention, media, and deck hint
  are unchanged.
- The app-side implementation is in
  `apps/api/src/fsrs_cards_api/modules/import_export/fszc.py` and
  `.../infrastructure/import_export/fszc_export.py`.

## What the external WebScrapBook package must do

- Emit `format_version: 3` in the container manifest.
- Replace the record `priority` field with `importance`, using `a`, `b`, or `c`
  (the app also accepts `1`–`3` on import; configured label text is a CSV feature, not
  a `.fszc` field).
- Keep reading v2 packages: when `priority` is present and `importance` is absent, the
  app resets the record to `c` and reports the count.
- Do not infer importance from deck names, tags, or the old 1–5 scale.

## Boundary

This is a handoff only. No change was made to the external WebScrapBook repository or to
the `fsrs-full` / `fsrs-exam-optimizer` repositories from this session.
