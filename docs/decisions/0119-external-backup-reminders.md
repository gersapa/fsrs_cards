---
title: "0119 — External backup reminders"
summary: "Desktop snapshots are automatic and local: they recover from a bad restore, accidental change, or schema upgrade, but they share the disk with the live…"
status: "Accepted"
date: "2026-11-11"
---

# 0119 — External backup reminders

- **Status:** Accepted
- **Date:** 2026-11-11

## Context

Desktop snapshots are automatic and local: they recover from a bad restore, accidental
change, or schema upgrade, but they share the disk with the live library. Nothing prompts
the user to make the one copy that survives losing that disk. ADR 0115 and ADR 0117 cover
automatic retention; ADR 0116 covers incremental media snapshots. This record adds only
the reminder to make a manual external copy.

## Decision

### Trigger and schedule

- The reminder is a per-profile preference, on by default at weekly.
- Cadence is stored as an amount plus a unit: days 1–30, weeks 1–4, or months 1–12.
  Presets map to 1 day, 1 week, and 1 month; anything else is a custom interval.
- The next due time is the last successful external export plus one interval. If no export
  exists, it is the tracking-start anchor plus one interval. Calendar months use
  end-of-month clamping and always add from the anchor, never from a previously clamped
  due date.
- A successful `POST /v1/maintenance/backups/export` records the export and clears the
  snooze. Failed or cancelled exports, internal snapshots, automatic/daily/pre-migration/
  pre-restore snapshots, restores, and the profile-deletion archive do not.
- “Later” snoozes by `min(30, max(1, round_half_up(0.2 × interval days)))` from the click.
  The snooze is persisted; the effective due time is the later of the normal due and the
  snooze. Changing cadence or enabled state clears a stale snooze.

### Storage and API

Schema **40**, migration `0042_external_backup_reminders`, adds to `backup_settings`:
`external_reminder_enabled` (default true), `external_reminder_amount` (1),
`external_reminder_unit` (`weeks`), nullable `external_default_directory`,
`external_reminder_started_at` (NOT NULL, server default `CURRENT_TIMESTAMP`, backfilled at
upgrade), nullable `external_last_export_at`, and nullable `external_snoozed_until`. The
migration also creates a default row for every existing user and makes the start anchor
non-null; a profile or user created later is initialized on the first reminder read.

The reminder is a separate sub-resource, `GET`/`PATCH
/v1/maintenance/backups/reminder` plus `POST .../reminder/snooze`. `GET` returns
`{supported, settings, status}` and withholds state on hosted PostgreSQL;
`PATCH` accepts only `enabled`, `amount`, `unit`, and `default_directory` and rejects other
fields, so server-owned timestamps cannot be written through the preferences API. The
existing `/backups/settings` contract and its full-row write are unchanged. The separate
reminder repository writes only reminder columns, so a base settings save cannot clobber
the tracking state.

The export request gains `mode: "exact" | "dated"` (default `exact`). With `dated`, the
destination is the configured parent and the copy is written into a fresh
`library-YYYYMMDD-HHMMSS-manual` child folder, with a numeric suffix on collision.
`export_for_user()` records the successful export; the plain `export()` path remains the
no-reminder copy used by profile deletion.

### UI

Settings → Data & backups gains a reminder block with an on/off switch, cadence and custom
range controls, an optional default parent folder, last-export/next-reminder status, and
**Back up to default location**. The internal manual snapshot button is renamed **Snapshot
now** to distinguish it from the external **Back up now**. A shell banner polls the
reminder on launch and while visible, offers **Back up now**, **Later**, and **Turn off**,
and is synchronized with Settings through `backup.reminderChanged`. With a configured
available parent, **Back up now** performs a dated export; otherwise it opens Settings on
Data & backups through a one-shot `settings.categoryRequested` intent. Desktop sends at
most one native notification per due occurrence, deduplicated through profile-scoped
storage; the browser workbench is in-app only.

### Boundaries

- The app never copies data to an external location by itself.
- Only the active profile is reminded; there is no background OS task.
- A missing default parent is a valid saved preference and warns rather than falling back.
- Hosted PostgreSQL reports the feature unsupported and shows no banner.
- This record does not move the library into a nested folder layout; that is a separate
  migration.

## Consequences

- A user who never made an external copy is prompted one interval after upgrade or profile
  creation, not immediately.
- The default parent accumulates dated, self-contained folders; no earlier copy is
  overwritten.
- The reminder is best-effort: it cannot know about copies made outside the app, and it
  only appears when the app runs.
- Native notification permission is requested only when a due reminder first needs it;
  denial leaves the in-app banner as the fallback.
- Schema 40 is a public contract addition; older libraries are migrated on launch.
