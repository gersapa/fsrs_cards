---
title: "0148 — FSZC import progress and cooperative cancel"
summary: "Report per-record .fszc import progress through a user-scoped in-process registry polled by the panel, and let the user cancel between records; committed chunks and ingested media stay."
status: "Accepted"
date: "2026-11-14"
---

# 0148 — FSZC import progress and cooperative cancel

- **Status:** Accepted
- **Date:** 2026-11-14
- **Related:** ADR 0125 (FSZC container import), ADR 0132 (multi-volume sets),
  ADR 0147 (record and entry caps).

## Context

`POST /v1/import/fszc` is one blocking multipart request: the backend parses the ZIP,
ingests media, and writes notes in chunks of 200 before returning the report. The panel
could only count finished parts, so a single large container showed no movement and could
not be stopped. The upload uses `fetch`, which observes neither upload bytes nor server
progress.

A 10,000-record container can run for a while, and its media ingestion happens before the
first note. The owner asked for a record counter `(n/N) × 100 %`, a record ticker, a rate
and ETA, and a cancel control next to the Import button.

## Decision

- Add an optional `progress_id` (8–64 characters, `[A-Za-z0-9_-]`) to the existing import
  form. The client generates a UUID per part.
- Keep an **in-process, user-scoped registry** (`modules/import_export/progress.py`) with a
  lock. The import pipeline updates it through a small `ProgressReporter` protocol:
  `reading` (indeterminate), `media` (asset counts), `notes` (record counts, including
  records skipped before the engine), then `done`, `cancelled`, or `failed`.
- Expose two read/control routes: `GET /v1/import/fszc/progress/{id}` and
  `POST /v1/import/fszc/progress/{id}/cancel`. Both require the normal user identity; a
  missing or expired id is a 404.
- The panel polls every 250 ms while its import promise is pending and aggregates parts
  using the inspected record total. It stops on a terminal snapshot, on completion, and
  on unmount. A 404 means "not registered yet" (the body upload precedes the entry) and
  never stops the import.
- Cancellation is **cooperative**: the note engine checks the flag before each row and
  media ingestion before each asset. The current chunk commits, notes already written and
  media already ingested stay, and the report carries `cancelled: true` with only the
  counts that happened. The service never fabricates progress or results.
- The progress response also carries the current `question_id` (or the first field with
  HTML tags stripped and whitespace collapsed, 120 characters) for the ticker. Throughput
  and ETA are computed in the panel from a rolling six-second window; no timing state is
  stored on the server.
- No schema change, no persisted setting, no job queue, and no background worker.

## Consequences

- The import response stays a normal `ImportReportOut`, so other import formats and the
  client contract are unchanged apart from the new optional form field and routes.
- The registry is per backend process. The desktop app runs one process, which is the
  supported local case. Under a multi-worker hosted deployment a poll may reach another
  worker and 404; the panel then stays indeterminate and cancel is best-effort. A future
  shared store or streaming transport would be a new ADR.
- Completed entries are kept for 60 seconds for the last poll and tests, pruned after one
  hour, and capped at 64 entries; progress is never written to the library.
- A cancelled import is a partial import, not a rollback. The help, the report panel, and
  the tests state this explicitly.
- Polling adds a few tiny GETs per second only while an import runs; the panel must stop
  the poller on every terminal path.
