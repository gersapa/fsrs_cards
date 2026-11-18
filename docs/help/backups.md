---
title: "Backups and external copies"
summary: "The reminder nudges the active profile to make an external copy. It is on by default and weekly. It never copies anything by itself and only appears while the…"
status: "Active"
date: "2026-11-13"
---

# Backups and external copies

FSRS Cards keeps two kinds of copy:

- **Snapshots** are managed automatically inside the profile (or a backup folder you
  choose). They protect against a bad restore, an accidental change, or a schema upgrade.
- **External copies** are portable folders you choose to put on another drive, a network
  share, or a synced folder. They are the copies that survive losing the disk.

## External backup reminder

The reminder nudges the active profile to make an external copy. It is on by default and
weekly. It never copies anything by itself and only appears while the app is running.

In **Settings → Data & backups → External backup reminder**:

- **Cadence:** Daily, Weekly, Monthly, or Custom. Custom accepts 1–30 days, 1–4 weeks, or
  1–12 months.
- **Default external location:** an optional parent folder. Each reminder backup creates a
  new folder such as `library-20261118-090000-manual` inside it, so an earlier copy is not
  replaced. Leave it blank to choose an exact folder each time.
- **Status:** the last external backup and the next reminder. “Due now” means the interval
  has passed.

The reminder is per profile. Switching profiles switches its settings and its timer.

## What resets the reminder

Only a successful external copy resets the timer:

- **Back up to default location** (when a default parent is set), or
- **Save a backup folder…** to any folder you choose.

The internal **Snapshot now** action, automatic snapshots, restoring, and the archive
written when a profile is deleted do not count. A failed or cancelled copy does not reset
the timer.

## Later and Turn off

- **Later** snoozes the reminder by 20% of the current interval, rounded to a whole day,
  with a minimum of one day and a maximum of 30 days. For a weekly reminder that is one
  day; for a monthly reminder it is six days.
- **Turn off** stops future reminders for the active profile. You can turn them back on in
  Settings.

The reminder is checked when the app starts and while it is open; there is no background
Windows task, so a due reminder waits until the next launch. Desktop sends one system
notification per due occurrence. If notifications are blocked, the banner remains.

## If the default location is unavailable

A disconnected external drive does not break the reminder. The app keeps the saved path,
shows a warning, and lets you choose another folder. It never silently falls back to an
internal folder or marks the backup as done.

## Copies and images

A portable backup folder contains `library.sqlite`, `library.media.sqlite`, a media
manifest and index, and the friendly-named images. **Restore from folder…** validates the
copy before replacing the current library. Do not edit files inside a backup folder or the
live `library.media` folder; their names and hashes are managed by the app.

A full collection `.fsz` archive in the Transfer panel is a different tool: it is a
portable, media-inclusive copy you can restore or merge, but it is not a database snapshot.
Use backups for recovery on this install, and `.fsz` to move or hand off a collection. A
`.fsz` is unencrypted, so treat it like the notes themselves.
