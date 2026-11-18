---
title: "Last-profile lifecycle and never-empty registry"
summary: "Deleting, erasing, or forgetting the last desktop profile now creates and opens a new empty Default, and the registry remains profiles.json."
status: "Delivered"
date: "2026-11-17"
adrs: "0150"
schema: "44"
---

# Last-profile lifecycle and never-empty registry

## Outcome

- Deleting the last remaining profile is now allowed. The delete path still writes the
  final portable archive and validates the short-lived authorization token before stopping
  the backend and removing the folder. Erase (forgotten password) and forget (missing
  folder) use the same removal transition.
- A pure `plan_removal` transition removes the entry and, when nothing remains, inserts a
  new `Default` with a fresh UUID, normal defaults, and no password, and makes it active.
  The replacement folder is created before the old folder is removed; the registry is
  saved once with one retry.
- `apply_profile_removal`/`finish_profile_removal` centralize archive, folder removal,
  registry save, and the restart decision, so delete, erase, and forget no longer diverge.
  The backend starts when the removed profile was active or a replacement was created.
- The Settings, Profiles window, and full-screen picker no longer block or disable the
  last-profile delete. They explain that a new Default is created, reload when the backend
  restarts, and keep the existing archive/password confirmations.
- Profile switching is unchanged: stop the sidecar, start it against the selected library,
  and reload the WebView. Copy now says "restarts the library backend and reloads the
  workbench" instead of "restarts the app".
- `profiles.json` stays the registry. The help page now lists the per-profile files
  (`library.sqlite` with WAL sidecars, `library.media.sqlite`, the `library.media\` image
  folder, the assistant index, and `backups\`) and the shared base-level files (`models\`,
  `logs\api.log`, `profiles.json`, `profile-archives\`).

## Verification

- `cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml`: clean.
- `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`: **35 passed**
  (including nine new registry/removal tests).
- `pnpm desktop:check`: passed.
- `pnpm workbench:typecheck`: passed.
- `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`:
  **13 passed**.
- `pnpm workbench:test`: **899 passed** across 115 files.
- `pnpm workbench:build`: passed (Vite production build; existing large-chunk warning
  only).
- `pnpm ci:frontend`: passed — 47 client tests, 899 workbench tests,
  client/workbench typechecks, and the production build.
- `cd apps/api && uv run pytest tests/integration/profiles -q`: **10 passed**.
- `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`:
  **17 passed**.
- `pnpm docs:generate && pnpm docs:check`: documentation is current.

## Notes

- No schema, migration, OpenAPI, or backend HTTP API change.
- The replacement Default has a new `library_id`. The removed profile's final archive is
  retained, but the existing foreign-library guard refuses it in the new profile. An
  "adopt foreign backup" flow remains future work; the help and ADR state this plainly.
- The packaged desktop drill (delete/erase/forget the last profile in the installed app)
  was not run in this session. The Rust tests cover the transition and orchestration, and
  the workbench typecheck/build covers the UI; a packaged manual pass remains the release
  check.
- Switching still restarts the backend and reloads the WebView; no in-process profile
  switch was added.
