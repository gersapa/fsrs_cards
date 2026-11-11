import type { FsrsCardsClient, ProfileStatusOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import type {
  PlatformAdapter,
  ProfileSummary,
  ProfilesList,
} from "../../platform";
import { hasDirtyEditors } from "../editorDirtyState";
import { FloatingWindow } from "../FloatingWindow";
import {
  formatLastUsed,
  profileAvatarColor,
  profileDeleteWarning,
  profileInitials,
  profileSwitchWarning,
  sortProfiles,
  validateProfileName,
} from "./profileModel";
import styles from "./ProfileManager.module.css";

export interface ProfileManagerProps {
  platform: PlatformAdapter;
  client: FsrsCardsClient;
  onClose: () => void;
  onSwitch: (profile: ProfileSummary) => Promise<void>;
  onProfileRenamed: (name: string) => void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The floating, non-modal profile manager opened from the Home sidebar. */
export function ProfileManager({
  platform,
  client,
  onClose,
  onSwitch,
  onProfileRenamed,
}: ProfileManagerProps) {
  const [list, setList] = useState<ProfilesList | null>(null);
  const [activeStatus, setActiveStatus] = useState<ProfileStatusOut | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [pendingSwitch, setPendingSwitch] = useState<ProfileSummary | null>(
    null,
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState("");
  const [renamePassword, setRenamePassword] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProfileSummary | null>(null);
  const [deleteName, setDeleteName] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBackup, setDeleteBackup] = useState<string | null>(null);
  const [forgetTarget, setForgetTarget] = useState<ProfileSummary | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordCurrent, setPasswordCurrent] = useState("");
  const [passwordNew, setPasswordNew] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [next, status] = await Promise.all([
        platform.listProfiles(),
        client.getProfileStatus().catch(() => null),
      ]);
      setList(next);
      setActiveStatus(status);
    } catch (caught) {
      setError(errorText(caught));
    }
  }, [client, platform]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const profiles = list ? sortProfiles(list) : [];
  const activeProfile = profiles.find((profile) => profile.active) ?? null;
  const activeHasPassword =
    activeStatus?.has_password ?? activeProfile?.locked ?? false;
  const passwordMinLength = activeStatus?.password_min_length ?? 8;

  async function create(): Promise<void> {
    const problem = validateProfileName(newName);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const created = await platform.createProfile(newName.trim());
      setNewName("");
      setCreateOpen(false);
      setMessage(
        `Profile “${created.name}” created. Choose Switch when you are ready.`,
      );
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmSwitch(): Promise<void> {
    if (!pendingSwitch) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await onSwitch(pendingSwitch);
      setPendingSwitch(null);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  function beginRename(profile: ProfileSummary): void {
    setError(null);
    setMessage(null);
    if (!profile.active && profile.locked) {
      setError("Open and unlock this profile before renaming it.");
      return;
    }
    setRenamingId(profile.id);
    setRenameName(profile.name);
    setRenamePassword("");
  }

  async function saveRename(profile: ProfileSummary): Promise<void> {
    const problem = validateProfileName(renameName);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (profile.active) {
        const next = await client.renameProfile({
          name: renameName.trim(),
          current_password: activeHasPassword ? renamePassword : null,
        });
        await platform.syncProfileIdentity(
          profile.id,
          next.display_name,
          next.has_password,
        );
        setActiveStatus(next);
        onProfileRenamed(next.display_name);
      } else {
        await platform.renameInactiveProfile(profile.id, renameName.trim());
      }
      setRenamingId(null);
      setRenamePassword("");
      setMessage("Profile renamed.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  function beginDelete(profile: ProfileSummary): void {
    setError(null);
    setMessage(null);
    setDeleteBackup(null);
    if (profiles.length <= 1) {
      setError("Create another profile before deleting the last one.");
      return;
    }
    if (!profile.active && profile.locked) {
      setError("Open and unlock this profile before deleting it.");
      return;
    }
    setDeleteTarget(profile);
    setDeleteName("");
    setDeletePassword("");
  }

  async function confirmDelete(): Promise<void> {
    const target = deleteTarget;
    if (!target) {
      return;
    }
    if (deleteName.trim() !== target.name) {
      setError("Type the profile name exactly to delete it.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (target.active) {
        const prepared = await client.prepareProfileDelete({
          password: activeHasPassword ? deletePassword : null,
        });
        setDeleteBackup(prepared.backup_path);
        await platform.deleteProfile(target.id, prepared.token);
        window.location.reload();
      } else {
        const backup = await platform.deleteProfile(target.id, null);
        setDeleteTarget(null);
        setMessage(
          backup
            ? `Profile deleted. Final backup: ${backup}`
            : "Profile deleted.",
        );
        await refresh();
      }
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmForget(): Promise<void> {
    if (!forgetTarget) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await platform.forgetProfile(forgetTarget.id);
      setForgetTarget(null);
      setMessage("Profile removed from the list.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(): Promise<void> {
    if (!activeProfile) {
      return;
    }
    if (passwordNew.length < passwordMinLength) {
      setError(`Passwords must be at least ${passwordMinLength} characters.`);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.setProfilePassword({
        current_password: activeHasPassword ? passwordCurrent : null,
        new_password: passwordNew,
      });
      await platform.syncProfileIdentity(
        activeProfile.id,
        next.display_name,
        next.has_password,
      );
      setActiveStatus(next);
      setPasswordCurrent("");
      setPasswordNew("");
      setMessage("Password saved.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function removePassword(): Promise<void> {
    if (!activeProfile) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.removeProfilePassword({
        current_password: passwordCurrent,
      });
      await platform.syncProfileIdentity(
        activeProfile.id,
        next.display_name,
        next.has_password,
      );
      setActiveStatus(next);
      setPasswordCurrent("");
      setPasswordNew("");
      setMessage("Password removed.");
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FloatingWindow
      title="Profiles"
      ariaLabel="Profiles"
      closeLabel="Close profiles window"
      resizeLabel="Resize profiles window"
      onClose={onClose}
      preferredWidth={620}
      preferredHeight={680}
      minWidth={480}
      minHeight={420}
      rememberSizeKey="fsrs-cards.profile-manager.size.v1"
      testId="profile-manager"
    >
      <div className={styles.manager}>
        <p className={styles.intro}>
          Manage the learners on this computer. Each profile has its own cards,
          settings, media, and backups.
        </p>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {message ? <p className={styles.message}>{message}</p> : null}

        {pendingSwitch ? (
          <section className={styles.warning} role="alertdialog" aria-label="Confirm profile switch">
            <p>{profileSwitchWarning(pendingSwitch, hasDirtyEditors())}</p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                onClick={() => setPendingSwitch(null)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primary}
                onClick={() => void confirmSwitch()}
                disabled={busy}
              >
                {busy ? "Switching…" : "Switch anyway"}
              </button>
            </div>
          </section>
        ) : null}

        {deleteTarget ? (
          <section
            className={styles.warning}
            role="alertdialog"
            aria-label="Confirm profile deletion"
          >
            <p>{profileDeleteWarning(deleteTarget)}</p>
            <label className={styles.field}>
              Type “{deleteTarget.name}” to confirm
              <input
                className={styles.input}
                value={deleteName}
                onChange={(event) => setDeleteName(event.target.value)}
                disabled={busy}
              />
            </label>
            {deleteTarget.active && activeHasPassword ? (
              <label className={styles.field}>
                Current password
                <input
                  className={styles.input}
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(event) => setDeletePassword(event.target.value)}
                  disabled={busy}
                />
              </label>
            ) : null}
            {deleteBackup ? (
              <p className={styles.hint}>Final backup: {deleteBackup}</p>
            ) : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteBackup(null);
                  setError(null);
                }}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.danger}
                onClick={() => void confirmDelete()}
                disabled={busy}
              >
                {busy ? "Deleting…" : "Delete profile"}
              </button>
            </div>
          </section>
        ) : null}

        {forgetTarget ? (
          <section
            className={styles.warning}
            role="alertdialog"
            aria-label="Remove missing profile"
          >
            <p>
              Remove “{forgetTarget.name}” from the list? Its folder is missing,
              so no data is deleted.
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                onClick={() => setForgetTarget(null)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.danger}
                onClick={() => void confirmForget()}
                disabled={busy}
              >
                Remove from list
              </button>
            </div>
          </section>
        ) : null}

        <div className={styles.list}>
          {list === null ? (
            <p className={styles.empty}>
              {error ? "Could not load profiles." : "Loading profiles…"}
            </p>
          ) : profiles.length === 0 ? (
            <p className={styles.empty}>
              No profiles yet. Create one to start using this computer.
            </p>
          ) : (
            profiles.map((profile) => {
              const isActive = profile.active;
              const isRenaming = renamingId === profile.id;
              const hasPassword = isActive
                ? activeHasPassword
                : profile.locked;
              return (
                <article
                  key={profile.id}
                  className={`${styles.row} ${
                    isActive ? styles.rowActive : ""
                  }`}
                >
                  <span
                    className={styles.avatar}
                    style={{ background: profileAvatarColor(profile.id) }}
                    aria-hidden="true"
                  >
                    {profileInitials(profile.name)}
                  </span>
                  <div className={styles.identity}>
                    {isRenaming ? (
                      <div className={styles.renameRow}>
                        <input
                          className={styles.input}
                          value={renameName}
                          maxLength={200}
                          autoFocus
                          disabled={busy}
                          onChange={(event) => setRenameName(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void saveRename(profile);
                            }
                            if (event.key === "Escape") {
                              setRenamingId(null);
                            }
                          }}
                        />
                        {isActive && activeHasPassword ? (
                          <input
                            className={styles.input}
                            type="password"
                            placeholder="Current password"
                            autoComplete="current-password"
                            value={renamePassword}
                            onChange={(event) =>
                              setRenamePassword(event.target.value)
                            }
                            disabled={busy}
                          />
                        ) : null}
                        <div className={styles.actions}>
                          <button
                            type="button"
                            className={styles.primary}
                            onClick={() => void saveRename(profile)}
                            disabled={busy}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className={styles.button}
                            onClick={() => setRenamingId(null)}
                            disabled={busy}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <span className={styles.name}>{profile.name}</span>
                        <span className={styles.meta}>
                          {formatLastUsed(profile.lastUsedAt)}
                        </span>
                        <span className={styles.badges}>
                          {isActive ? (
                            <span className={styles.badge}>Current</span>
                          ) : null}
                          {hasPassword ? (
                            <span className={styles.badgeLocked}>Password</span>
                          ) : null}
                          {profile.legacyDefault ? (
                            <span className={styles.badgeMuted}>Default</span>
                          ) : null}
                          {profile.missing ? (
                            <span className={styles.badgeMissing}>
                              Folder missing
                            </span>
                          ) : null}
                        </span>
                      </>
                    )}
                  </div>
                  {!isRenaming ? (
                    <div className={styles.actions}>
                      {!isActive && !profile.missing ? (
                        <button
                          type="button"
                          className={styles.button}
                          onClick={() => setPendingSwitch(profile)}
                          disabled={busy}
                        >
                          Switch
                        </button>
                      ) : null}
                      {!profile.missing ? (
                        <button
                          type="button"
                          className={styles.button}
                          onClick={() => beginRename(profile)}
                          disabled={busy || (!isActive && profile.locked)}
                          title={
                            !isActive && profile.locked
                              ? "Open and unlock this profile first."
                              : undefined
                          }
                        >
                          Rename
                        </button>
                      ) : null}
                      {isActive ? (
                        <button
                          type="button"
                          className={styles.button}
                          onClick={() => {
                            setPasswordOpen(true);
                            setPasswordCurrent("");
                            setPasswordNew("");
                            setError(null);
                            setMessage(null);
                          }}
                          disabled={busy}
                        >
                          Password…
                        </button>
                      ) : null}
                      {profile.missing ? (
                        <button
                          type="button"
                          className={styles.danger}
                          onClick={() => setForgetTarget(profile)}
                          disabled={busy}
                        >
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={styles.danger}
                          onClick={() => beginDelete(profile)}
                          disabled={
                            busy ||
                            profiles.length <= 1 ||
                            (!isActive && profile.locked)
                          }
                          title={
                            profiles.length <= 1
                              ? "Create another profile before deleting the last one."
                              : !isActive && profile.locked
                                ? "Open and unlock this profile first."
                                : undefined
                          }
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  ) : null}
                </article>
              );
            })
          )}
        </div>

        {createOpen ? (
          <div className={styles.createRow}>
            <input
              className={styles.input}
              value={newName}
              maxLength={200}
              placeholder="New profile name"
              autoFocus
              disabled={busy}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void create();
                }
                if (event.key === "Escape") {
                  setCreateOpen(false);
                }
              }}
            />
            <button
              type="button"
              className={styles.primary}
              onClick={() => void create()}
              disabled={busy}
            >
              Create
            </button>
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                setCreateOpen(false);
                setNewName("");
                setError(null);
              }}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              setCreateOpen(true);
              setError(null);
              setMessage(null);
            }}
            disabled={busy}
          >
            + New profile
          </button>
        )}

        {passwordOpen && activeProfile ? (
          <section className={styles.passwordBox} aria-label="Profile password">
            <h3>Password for {activeProfile.name}</h3>
            <p className={styles.hint}>
              At least {passwordMinLength} characters. The password protects app
              access, not the files on disk, and there is no recovery if it is
              forgotten.
            </p>
            {activeHasPassword ? (
              <label className={styles.field}>
                Current password
                <input
                  className={styles.input}
                  type="password"
                  autoComplete="current-password"
                  value={passwordCurrent}
                  onChange={(event) => setPasswordCurrent(event.target.value)}
                  disabled={busy}
                />
              </label>
            ) : null}
            <label className={styles.field}>
              {activeHasPassword ? "New password" : "Set a password"}
              <input
                className={styles.input}
                type="password"
                autoComplete="new-password"
                value={passwordNew}
                onChange={(event) => setPasswordNew(event.target.value)}
                disabled={busy}
              />
            </label>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primary}
                onClick={() => void savePassword()}
                disabled={busy}
              >
                {activeHasPassword ? "Change password" : "Set password"}
              </button>
              {activeHasPassword ? (
                <button
                  type="button"
                  className={styles.danger}
                  onClick={() => void removePassword()}
                  disabled={busy}
                >
                  Remove password
                </button>
              ) : null}
              <button
                type="button"
                className={styles.button}
                onClick={() => {
                  setPasswordOpen(false);
                  setPasswordCurrent("");
                  setPasswordNew("");
                  setError(null);
                }}
                disabled={busy}
              >
                Close
              </button>
            </div>
          </section>
        ) : null}

        <p className={styles.note}>
          Switching restarts the app. An active review is paused first, and
          unsaved editor drafts are discarded after confirmation.
        </p>
      </div>
    </FloatingWindow>
  );
}
