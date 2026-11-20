---
title: "Profile action modal dialogs"
summary: "Switch, create, rename, password, delete, erase, and remove profile actions now use one shared floating modal frame across every surface."
status: "Delivered"
date: "2026-11-20"
---

# Profile action modal dialogs

## Outcome

- Added a shared `ProfileDialog` frame (`apps/workbench/src/shell/profile/ProfileDialog.tsx`)
  with a portal, dimmed backdrop, `role="dialog"`/`aria-modal`, Tab containment, focus
  restoration, Escape/backdrop dismissal, busy blocking, inline errors, and danger styling.
- Added action dialogs for switch, create/rename, set/change/remove password, delete/erase,
  and remove-missing-folder. Each owns its fields, validation, busy state, and error.
- Migrated all four surfaces:
  - `ProfileManager`: all row actions and creation now open dialogs; the Profiles window
    keeps its list, badges, and success messages.
  - `ProfilePicker`: switch/create/delete/remove now use dialogs; the picker still opens
    the switch dialog after creating and reloads full mode when the backend restarts.
  - `ProfileSettingsSection`: inline rename/password/delete forms became
    **Rename profile…**, **Set/Change password…**, **Remove password…**, and
    **Delete this profile…** buttons that open dialogs.
  - `ProfileLockScreen`: the inline erase box became the erase dialog; the unlock form is
    unchanged.
- Escape reuses `useEscapeToClose` in the capture phase, so closing a profile dialog does
  not also close the Profiles `FloatingWindow`. The frame portals above the floating
  window/picker/lock screen using the new `--z-profile-dialog` layer token.
- Added pure helpers for exact-name confirmation, password minimum/current-password
  validation, erase/remove warnings, and error text, with Vitest coverage.

## Verification

- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`:
  **20 passed**.
- `pnpm workbench:typecheck`: passed.
- `pnpm workbench:test`: **1,074 passed** across 129 files.
- `pnpm workbench:build`: passed (existing large-chunk warning only).
- `pnpm ci:frontend`: passed — 54 client tests, 1,074 workbench tests, client/workbench
  typechecks, and the production build.
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`:
  **17 passed**.
- `pnpm docs:generate && pnpm docs:check`: current.
- Packaged manual drill was not run in this session; it remains the release check for the
  Tauri-only dialog interactions (Escape/backdrop/busy/focus, nested picker/lock-screen
  dialogs, and the switch restart).

## Notes

- No backend, schema, migration, OpenAPI, or client-contract change.
- No ADR: this is a presentation refactor using existing dialog patterns.
- Existing behavior preserved: password-protected inactive profiles still cannot be
  renamed or deleted from the picker; the picker's inactive delete remains a simple
  confirmation; create still does not switch automatically in the Profiles window; the
  picker still prompts to switch after create; last-profile delete creates a new Default.
- The shared dialog has no jsdom component test; the repository has no
  `@testing-library/react`/jsdom dependency and this slice does not add one.
