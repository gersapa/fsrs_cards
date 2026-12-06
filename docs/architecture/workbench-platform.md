---
title: "Workbench Platform"
summary: "Platform adapters, import and export UI, and the API client boundary."
status: "Active"
date: "2026-12-05"
---

# Workbench Platform

- **Status:** Platform adapters, transfer UI, and the API client boundary.
- **Date:** 2026-12-05

## Platform adapters

`src/platform/` exposes `PlatformAdapter` (`resolveBackend`, `restartBackend`,
`revealPath`, `canLogin`, `getSessionToken`, `setSessionToken`, `canRestoreBackups`,
`canManageBackupFiles`, `restoreBackup`, `chooseBackupFolder`, `chooseBackupFile`,
`openExternal`, `notify`). `restoreBackup` carries the validated media format, whether the
source is a folder, and the expected library id.
`createPlatformAdapter` chooses the browser or Tauri implementation; dynamic Tauri imports
stay inside `src/platform/tauri.ts`. Panels never import Tauri APIs. Adding a desktop
capability requires a plugin, Rust initialization, a capability entry, and an adapter
method. `notify` is used by the external backup reminder; it requests permission when the
first due reminder needs it and silently does nothing when permission is denied, leaving
the in-app banner as the fallback.

`resolveBackend` returns a `BackendInfo` with `status` (`starting`, `ready`, or `error`),
`baseUrl`, an optional per-launch `token`, and the library/log paths. The browser adapter
returns `/api` plus optional `VITE_API_BASE_URL`/`VITE_API_TOKEN` overrides. The Tauri
adapter invokes `backend_info` and polls while the sidecar is starting; `restartBackend`
invokes `backend_restart` and `revealPath` opens Explorer at the log file.

`App.tsx` resolves the backend asynchronously, fetches `/v1/auth/config`, and probes
`/v1/auth/me`. It renders `BootScreen` while starting or on a backend error, `LoginScreen`
when hosted login is enabled and no usable token exists, and the workbench only when ready.
Panel services receive the base URL and token; every panel continues to use `useServices()`.

Browser sessions store only the raw token in `localStorage`
(`fsrs-cards.session.token.v1`). A stored session takes precedence over a build-time
`VITE_API_TOKEN`; the desktop ignores stored sessions and uses its launch token. Sign-out
calls `/v1/auth/logout`, clears the token, and returns to login. A 401 on a session-bearing
client clears the token and returns to login; local/Tauri clients do not show login.

## Import and export in the UI

The Transfer panel has two tabs, `Import` and `Export`, with a complete ARIA tab list and
keyboard navigation (`TransferTabs`). Import is file-first. `FileSection` accepts one file;
`ImportScreen` inspects it with `POST /v1/import/inspect/file`, and `PreflightSummary` shows
the manifest-authoritative format, counts, samples, warnings, and record errors. The
extension is only a hint: a mismatch warns and requires confirmation. With no file selected,
a paste event on the active Import tab reads Tab/Pipe-delimited text from the clipboard,
ignores editable targets, and feeds an in-memory `.txt` file through the same inspect path; a
selected file ignores further paste. For text files, `importModel.ts` detects the first
content row as a header only when enough cells are known field or table labels, so a leading
blank line or a Q&A first row stays data. The screen then renders `DestinationSection`,
`OptionsSection`, and, for delimited text, `FieldMappingSection` with the shared positional
mapping.
Behavior settings are profile-local
(`fsrs-cards.transfer.default-import-delimiter.v1` and the behavior record); destination, tag
text, and mapping are per run. The behavior record also carries the default importance tier
(**c** unless changed), the notes-table `#importance column` toggle, and the export
checkbox. A sticky `ActionBar` owns Import, the progress box, and the
blocking reason, so Import is disabled only for an error the user can see.

Delimited import maps regular column N to field N of each row's note type and resolves the
note type and deck per row. Fields use Tab or Pipe; tags always use commas, with quoting for
a tag that contains a comma or quote. `FieldMappingSection` and `MappingPreview` render two selector lists:
**Special columns** (note type, deck, GUID, tags, importance, retention) and **Fields**. Source
options read `3. front` with a header and `Column 3` without one; there is no drag or drop.
The fields list keeps ten rows visible and scrolls. The right column shows the real field
names when every row resolves to one note type and `Field 1…N` when the file carries several;
the distinction is the resolved type count, not whether a note-type column is mapped. Inspect
returns low-cardinality column profiles (up to 31 values, each with a count and up to five
sample rows) so the preview can group one row per type without a second upload. The preview
shares a ten-row budget, gives every type at least one row past ten types, and caps at 30
types with a truncation notice. `#key:value` headers are hints, not authority. The action
sends column indices. A single-transaction mode uses row savepoints and rolls back every row
on cancel or a fatal error. One note type and one deck per row are supported; mixed-type
selections use sequential columns.

Archives (`.fsz`, `.fszd`) show a preflight summary and note samples, then Auto, Restore, or
Merge plus notes/note-type update conditions, safe note-type copy, the Restore-only
learning-progress toggle, and tag options. UWorld containers show the embedded note type,
note-type mode, deck path, source, and shared note options. A split set is detected from
`part01`; `setImport.ts` stages every part, validates the set block, and commits once, with
the commit polling a progress id. Progress and cancellation share the shell
`shell/progress/StagedProgress` component. Its model (`stageProgress.ts`) is pure and its
view is built by `transferProgress.ts`: a segmented overall bar across Upload, Read, Media,
and Records (Stage parts plus the import stages for a split set) over a detailed
current-stage bar with count, ticker, throughput, ETA, and stall text. The overall measure is
imported records; media and section counts stay in their own stage. A finished run is
replaced by a completion summary.

`ImportResult` renders the unified New / Updated / Skipped / Failed report: exact counts, up
to 200 detail rows per group, the format/mode/media/source summary, a full-log download from
`GET /v1/import/reports/{id}/log.csv`, and **Show in Browser**. Show in Browser emits
`browse.notesRequested`; the Browser replaces its filter with the group's note IDs and shows
a first-200 notice when the group was capped. A successful import emits `library.changed`
and offers **Review these cards** (`review.requested`).

The Export tab uses `FormatSelector`, `ScopeSection`, `ExportOptionsSection`,
`ExportSummary`, and `ExportResult`. It offers collection archive (`.fsz`), deck archive
(`.fszd`), notes table, cards table, and UWorld container (`.fszc`) over one shared scope:
whole collection, deck, deck + subdecks, search, Browser selection, saved search, or note
GUID list. A normal open defaults to Deck archive, a deck row opens Deck archive at that
deck, and the Browser selection and Note Editor open Notes table. UWorld export is offered
only when the live summary resolves the scope to one Multiple Choice note type.

Live summaries come from `/v1/export/fsz/summary`, `/v1/export/notes-table/summary`,
`/v1/export/cards-table/summary`, and `/v1/export/fszc/summary`. Saving uses
`platform.saveBinaryResponse` for archives and containers and `platform.saveTextFile` for
tables. Archives and containers use a progress id and Cancel. `.fsz` and `.fszd` report
reading, media, and writing; `.fszc` also reports record reading, media, and container build
progress, and its save stage follows the bytes written. A cancelled save is reported
without leaving a partial file. The result banner reports the saved path, counts, **Show in
folder** when the platform provides a path, and **Export again**.

The Browser and Note Editor no longer save JSON or CSV copies directly. Their **Export**
menus emit `transfer.exportRequested` with the current note or selection as a notes- or
cards-table scope. A deck row's Export emits the deck-archive scope. A deck row's Import
emits `transfer.importRequested`. The shell retargets an already-open Transfer panel through
`transfer.importIntent` and `transfer.exportIntent`; it opens a new panel and passes a
pending intent when none exists. Library JSON remains API-only.

Settings includes a "Data & backups" section backed by `/v1/maintenance/backups`: it lists
snapshots (reason, time, size, schema, image count/size, and Recent/Daily/Weekly/Monthly
tier badges), creates a **Snapshot now** manual snapshot, reveals the backups folder, and
edits the automatic interval (5–240 minutes) and the four GFS counts (recent 1–100;
daily/weekly/monthly may be 0). The list reports the effective recovery window, total disk
use, and an unavailable custom folder rather than silently looking empty. Restore is only
offered when `platform.canRestoreBackups`; selecting a snapshot validates it through the
API, creates a pre-restore snapshot, invokes the Rust restore command with the validated
media format and library id, and reloads the app on success (or shows a reload action after
a post-stop failure).

The section also renders the external backup reminder from
`/v1/maintenance/backups/reminder`: an on/off switch, a Daily/Weekly/Monthly/Custom
cadence (custom days 1–30, weeks 1–4, months 1–12), an optional default parent folder,
last-export and next-reminder status, and a **Back up to default location** action that
uses a dated export. The reminder draft is saved with its own PATCH, independently of the
full-row backup settings. A blank default folder means the user chooses an exact folder
with **Save a backup folder…**; a missing configured parent warns but remains a valid
saved preference. Only a successful export resets the timer; **Snapshot now** and restores
do not.

A shell-level banner polls `/v1/maintenance/backups/reminder` on launch, every 60 seconds
while the window is visible, on visibility/focus changes, and after
`backup.reminderChanged`. It renders only when the active profile's reminder is enabled
and due, and offers **Back up now**, **Later (N days)**, and **Turn off**. With a
configured available parent, **Back up now** writes a dated folder directly and emits a
status hint; with no usable default it sets a one-shot settings target and opens
**Data & backups** through `pane.openRequested` + `settings.categoryRequested`. The
banner and Settings stay in sync through `backup.reminderChanged`. Desktop calls
`platform.notify` at most once per due occurrence, deduplicated through profile-scoped
storage; the browser workbench never emits a native notification and relies on the
in-app banner. Hosted PostgreSQL reports the reminder unsupported, so no banner appears.

When `platform.canManageBackupFiles` is true (desktop only), the section also offers
**Save a backup folder…**, **Restore from file…**, and **Restore from folder…**. The Rust
shell owns the folder and file pickers; the workbench never imports Tauri APIs. Saving a
copy writes a self-contained folder (main database, media metadata, manifest, index, and
friendly-named images) and asks before replacing a non-empty folder. Restoring validates the
source first, warns when images are absent or legacy, and uses the same two-step confirmed
restore. The browser workbench shows the settings and snapshot list but hides the folder and
file actions.

## API client

- Backend OpenAPI is the contract; `docs/contracts/openapi.v1.json` is committed and
  documents the `BearerAuth` scheme on protected operations.
- `pnpm client:generate` writes `packages/api-client/src/generated/schema.d.ts`; never
  hand-edit it.
- Preset options are read/written through `GET/PATCH /v1/presets/{id}/options`; card
  suspension through `GET /v1/cards/{id}/suspension` and `POST/DELETE
  /v1/cards/{id}/suspend`. The Review panel reads the item's `preset_id` to load timer and
  auto-advance settings.
- The hand-written client wraps `fetch`, maps the error envelope to `FsrsCardsApiError`,
  accepts `baseUrl`/`authToken`/`fetch`/`onUnauthorized` options, and is injectable for
  tests. It also exposes `getAuthConfig`, `register`, `login`, `me`, `logout`, `listBackups`,
  `createBackup`, `getBackupSettings`, `updateBackupSettings`, `exportBackup`, and
  `validateBackup`.
- The Vite dev server proxies `/api/*` to `127.0.0.1:8000`, stripping the prefix.
- A packaged build has no proxy: the client receives the sidecar's dynamic loopback URL
  and the per-launch bearer token from the platform adapter.
