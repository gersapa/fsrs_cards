---
title: "Profiles"
summary: "A profile is a separate learner's library on this computer. Each profile has its own cards, notes, decks, review history, statistics, settings, media, and…"
status: "Active"
date: "2026-11-22"
---

# Profiles

A **profile** is a separate learner's library on this computer. Each profile has its own
cards, notes, decks, review history, statistics, settings, media, and backups. Profiles
are for different people sharing one Windows account; they are not hosted accounts and
they never share cards or settings.

**Where to find it.** Open **Settings → Profile**, the **Profiles** panel from Home, or
the startup profile picker. The Settings section and the Profiles panel have a `?`; the
startup picker has a **Help** link.

## Managing profiles

**Home → Profiles…** opens the Profiles panel in the middle pane, beside the workbench.
It is an ordinary pane: it takes part in the saved layout, and choosing **Profiles…** again
focuses it rather than opening another. The panel lists every profile with an initial
avatar, name, last-used time, and badges for **Current**, **Password**, **Default**, and
**Folder missing**.

Every profile action opens a centered dialog. **Ctrl/Cmd+S** confirms the open
dialog, the same as its primary button; **Ctrl/Cmd+W** cancels it like **Cancel**.
**Cancel**, `Esc`, or clicking outside the
dialog closes it without changing anything; while the action is running, those are
disabled. Errors and validation stay inside the dialog.

- **Switch** — shown on other profiles. The dialog explains that switching restarts the
  library backend and reloads the workbench; an active review is paused first and unsaved
  editor drafts are discarded. Confirm with **Restart and switch**.
- **Rename** — opens a dialog with the current name and, when one is set, the current
  password. Another profile without a password can also be renamed from the window. A
  password-protected profile that is not open must be opened and unlocked first.
- **Password…** — opens a dialog for the current profile: set or change the optional
  password. **Remove password…** opens the matching confirmation dialog. The minimum is
  8 characters.
- **Delete** — opens a dialog that asks you to type the profile name and, for a protected
  active profile, the current password. It writes a final portable backup outside the
  profile before removing it. Deleting the last profile creates and opens a new empty
  **Default** profile.
- **Remove** — for a profile whose folder is missing; opens a confirmation that removes
  only the list entry, because there is no data left to delete.
- **+ New profile** — opens a create dialog for an empty profile with the normal defaults.
  It does not switch automatically; choose **Switch** when ready.

The workbench header and status bar show the active profile name, for example
`Local library · Alice`.

## Switching profiles

Open the command palette (`Ctrl/Cmd+K`) and choose **Switch profile…**, or use
**Settings → Profile**. A switch restarts the library backend and reloads the workbench.

- The switch dialog names the target profile and warns about the restart.
- An active review is paused first; you can resume it from Session History after
  switching back.
- Unsaved note-editor drafts are discarded. The dialog says so when an editor has
  changes.
- The selected profile opens in the same window.
- Each profile remembers its own window placement. The app opens maximized by default;
  after you resize or move the window, that placement is saved for the active profile and
  restored the next time it opens or when you switch back to it.

**Create profile…** in the command palette, or the picker's create dialog, makes a new
empty profile with the normal default deck, preset, and settings.

## Passwords

A profile password is optional. Set, change, or remove it in **Settings → Profile** or in
the Profiles panel's **Password…** action for the current profile; both open a dialog, and
**Remove password…** opens a confirmation dialog.

- Passwords are at least 8 characters.
- A protected profile locks on every app start and every switch restart. Enter the
  password on the lock screen to open it.
- The password prevents someone using this desktop from opening the profile through the
  app. It **does not encrypt** the library or backup files; anyone with filesystem access
  can read them.
- There is no password recovery. Backups are the recovery path.

## Forgot the password

The lock screen offers **Forgot the password? → Erase this profile**. The erase dialog
asks you to type the profile name exactly, then confirm. This permanently removes the
profile folder, including any backups stored inside it. Backups in an external or shared
folder remain and can be restored later. Anyone at the machine can use this escape hatch,
so the password is not a defence against a determined local user.

## Deleting a profile

**Settings → Profile → Delete this profile…** or the Profiles panel's **Delete** opens a
confirmation dialog. It writes a final portable backup outside the profile folder,
then removes the profile. Backups stored inside the folder are deleted; external/
shared-folder backups remain. You must type the profile name and provide the current
password when one is set.

The last remaining profile can be deleted. Because the app always needs one profile, it
then creates and opens a new empty **Default** profile with the normal defaults. The final
archive of the removed profile is kept, but the new Default is a different library with a
new identity, so that archive cannot be restored into it. Keep external backups if you
may want the old data back.

Inactive profiles that have no password can also be deleted from the profile picker.
Inactive profiles with a password must be opened and unlocked first.

## Backups and files

Backups and backup settings are per profile. The default backup folder is inside that
profile; you can choose an external folder in **Settings → Data & backups**. A shared
folder is safe: the app only lists and prunes snapshots belonging to the open profile.
The optional [external backup reminder](backups.md) is also per profile, with its own
cadence, last-export time, and snooze state.

On Windows the app keeps:

- `%LOCALAPPDATA%\app.fsrscards.workbench\profiles.json` — the profile list.
- `%LOCALAPPDATA%\app.fsrscards.workbench\window-state.json` — each profile's remembered
  window placement on this device; it is not part of a profile backup.
- `%LOCALAPPDATA%\app.fsrscards.workbench\profiles\<id>\` — one profile's
  `library.sqlite` and its `-wal`/`-shm` sidecars, `library.media.sqlite` and the
  `library.media\` image folder, the assistant index, and default backups under
  `backups\`.
- `%LOCALAPPDATA%\app.fsrscards.workbench\models\` — the shared embedding model.
- `%LOCALAPPDATA%\app.fsrscards.workbench\logs\api.log` — the backend log shared by
  profiles.
- `%LOCALAPPDATA%\app.fsrscards.workbench\profile-archives\` — final backups written
  before a profile is deleted.

Copying or moving a profile folder by hand is unsupported because it duplicates the
library identity. Use backups and the restore flow instead.

## Development note

Profile management is available only when the desktop shell owns and initializes its
backend. The development shell started with `pnpm desktop:dev` normally uses the external
dev API and does not manage profiles; in that mode the **Profiles…** action and Settings →
Profile are hidden. To exercise profiles in development, run
`pnpm desktop:backend:build`, make sure `FSRS_CARDS_API_URL` is unset, set
`FSRS_CARDS_SPAWN_BACKEND=1`, then run `pnpm desktop:dev`. The packaged app always manages
its own backend.

## Hosted accounts

The hosted web version still uses separate email/password accounts in PostgreSQL. Local
profiles do not change hosted login, and hosted accounts are not synchronized with a
desktop profile.
