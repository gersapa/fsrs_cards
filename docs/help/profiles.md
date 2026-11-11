# Profiles

A **profile** is a separate learner's library on this computer. Each profile has its own
cards, notes, decks, review history, statistics, settings, media, and backups. Profiles
are for different people sharing one Windows account; they are not hosted accounts and
they never share cards or settings.

## Switching profiles

Open the command palette (`Ctrl/Cmd+K`) and choose **Switch profile…**, or use
**Settings → Profile**. A switch restarts the app.

- An active review is paused first; you can resume it from Session History after
  switching back.
- Unsaved note-editor drafts are discarded. The confirmation says so when an editor has
  changes.
- The selected profile opens in the same window.

**Create profile…** in the command palette, or the picker's create form, makes a new
empty profile with the normal default deck, preset, and settings.

## Passwords

A profile password is optional. Set, change, or remove it in **Settings → Profile**.

- Passwords are at least 8 characters.
- A protected profile locks on every app start and every switch restart. Enter the
  password on the lock screen to open it.
- The password prevents someone using this desktop from opening the profile through the
  app. It **does not encrypt** the library or backup files; anyone with filesystem access
  can read them.
- There is no password recovery. Backups are the recovery path.

## Forgot the password

The lock screen offers **Forgot the password? → Erase this profile**. Type the profile
name exactly and confirm. This permanently removes the profile folder, including any
backups stored inside it. Backups in an external or shared folder remain and can be
restored later. Anyone at the machine can use this escape hatch, so the password is not a
defence against a determined local user.

## Deleting a profile

**Settings → Profile → Delete this profile** writes a final portable backup outside the
profile folder, then removes the profile. Backups stored inside the folder are deleted;
external/shared-folder backups remain. You must type the profile name and provide the
current password when one is set.

The last remaining profile cannot be deleted normally. Create another profile first, or
use the lock screen's erase path if the password is lost.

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
- `%LOCALAPPDATA%\app.fsrscards.workbench\profiles\<id>\` — one profile's library,
  media, index, and default backups.
- `%LOCALAPPDATA%\app.fsrscards.workbench\profile-archives\` — final backups written
  before a profile is deleted.

Copying or moving a profile folder by hand is unsupported because it duplicates the
library identity. Use backups and the restore flow instead.

## Hosted accounts

The hosted web version still uses separate email/password accounts in PostgreSQL. Local
profiles do not change hosted login, and hosted accounts are not synchronized with a
desktop profile.
