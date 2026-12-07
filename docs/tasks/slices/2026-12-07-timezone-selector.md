---
title: "Common time zones in Settings"
summary: "Settings' study calendar now offers common IANA time zones in a grouped select, and a new profile adopts the device time zone at boot while keeping an unrecognized saved zone selectable."
status: "Delivered"
date: "2026-12-07"
---

# Common time zones in Settings

## Objective

Make the study-calendar time zone easy to choose from the app settings. The
free-text IANA field allowed typos and offered no guidance, and a new profile
should match the user's local calendar without a manual first step.

## Changes

- New `apps/workbench/src/panels/settings/timeZones.ts` lists common IANA zones
  grouped as UTC, Americas, Europe, Africa and the Middle East, Asia, and
  Oceania, each with a readable label.
- `SettingsPanel` renders the stored value in a grouped select. A zone already
  saved in the profile but absent from the common list stays selectable under
  **Saved in this profile**, so an existing choice is never silently rewritten
  to UTC.
- New `apps/workbench/src/app/timeZoneDetection.ts` reads the device's IANA
  zone from `Intl.DateTimeFormat().resolvedOptions().timeZone`. At boot (and
  after login or registration) the app adopts it when the backend still holds
  the seeded `version = 1`, `timezone = "UTC"` settings. Any saved version is
  left alone, so a deliberate UTC choice is preserved.
- The study-calendar hint explains that the zone and day-start hour define the
  study day and are saved in the active profile.

## No schema, API, or scheduler change

The stored `user_settings.timezone` column, profile export and import, and
`fsrs_core` validation are unchanged. The backend keeps the UTC seed as the
fallback when detection is unavailable.

## Verification

- `apps/workbench/tests/timeZones.test.ts` covers grouping, saved-value
  preservation, deduplication, and the blank-value UTC fallback.
- `apps/workbench/tests/timeZoneDetection.test.ts` covers adoption of the
  device zone and the cases that must not overwrite a saved value.
- `pnpm workbench:typecheck`, the targeted Vitest files,
  `pnpm workbench:build`, and the documentation gate pass.
