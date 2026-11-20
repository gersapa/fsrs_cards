import type { FsrsCardsClient, ProfileStatusOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import type {
  PlatformAdapter,
  ProfileSummary,
  ProfilesList,
} from "../../platform";
import { hasDirtyEditors } from "../editorDirtyState";
import { FloatingWindow } from "../FloatingWindow";
import { HelpButton } from "../HelpButton";
import { ProfileDeleteDialog } from "./ProfileDeleteDialog";
import { ProfileNameDialog } from "./ProfileNameDialog";
import { ProfilePasswordDialog } from "./ProfilePasswordDialog";
import { ProfileRemoveDialog } from "./ProfileRemoveDialog";
import { ProfileSwitchDialog } from "./ProfileSwitchDialog";
import {
  formatLastUsed,
  profileAvatarColor,
  profileErrorText,
  profileInitials,
  sortProfiles,
} from "./profileModel";
import styles from "./ProfileManager.module.css";

export interface ProfileManagerProps {
  platform: PlatformAdapter;
  client: FsrsCardsClient;
  onClose: () => void;
  onSwitch: (profile: ProfileSummary) => Promise<void>;
  onProfileRenamed: (name: string) => void;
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
  const [createOpen, setCreateOpen] = useState(false);
  const [switchTarget, setSwitchTarget] = useState<ProfileSummary | null>(null);
  const [renameTarget, setRenameTarget] = useState<ProfileSummary | null>(null);
  const [passwordMode, setPasswordMode] = useState<"save" | "remove" | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<ProfileSummary | null>(null);
  const [forgetTarget, setForgetTarget] = useState<ProfileSummary | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [next, status] = await Promise.all([
        platform.listProfiles(),
        client.getProfileStatus().catch(() => null),
      ]);
      setList(next);
      setActiveStatus(status);
    } catch (caught) {
      setError(profileErrorText(caught));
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

  function openCreate(): void {
    setError(null);
    setMessage(null);
    setCreateOpen(true);
  }

  function openRename(profile: ProfileSummary): void {
    setError(null);
    setMessage(null);
    if (!profile.active && profile.locked) {
      setError("Open and unlock this profile before renaming it.");
      return;
    }
    setRenameTarget(profile);
  }

  function openDelete(profile: ProfileSummary): void {
    setError(null);
    setMessage(null);
    if (!profile.active && profile.locked) {
      setError("Open and unlock this profile before deleting it.");
      return;
    }
    setDeleteTarget(profile);
  }

  async function switchProfile(target: ProfileSummary): Promise<void> {
    await onSwitch(target);
    setSwitchTarget(null);
  }

  async function createProfile(input: { name: string }): Promise<void> {
    const created = await platform.createProfile(input.name);
    setCreateOpen(false);
    setMessage(
      `Profile “${created.name}” created. Choose Switch when you are ready.`,
    );
    await refresh();
  }

  async function renameProfile(input: {
    name: string;
    currentPassword: string | null;
  }): Promise<void> {
    const target = renameTarget;
    if (!target) {
      throw new Error("The profile is no longer selected.");
    }
    if (target.active) {
      const next = await client.renameProfile({
        name: input.name,
        current_password: activeHasPassword ? input.currentPassword : null,
      });
      await platform.syncProfileIdentity(
        target.id,
        next.display_name,
        next.has_password,
      );
      setActiveStatus(next);
      onProfileRenamed(next.display_name);
    } else {
      await platform.renameInactiveProfile(target.id, input.name);
    }
    setRenameTarget(null);
    setMessage("Profile renamed.");
    await refresh();
  }

  async function savePassword(input: {
    currentPassword: string | null;
    newPassword: string | null;
  }): Promise<void> {
    if (!activeProfile) {
      throw new Error("The active profile is unavailable.");
    }
    if (!input.newPassword) {
      throw new Error("Enter a new password.");
    }
    const next = await client.setProfilePassword({
      current_password: activeHasPassword ? input.currentPassword : null,
      new_password: input.newPassword,
    });
    await platform.syncProfileIdentity(
      activeProfile.id,
      next.display_name,
      next.has_password,
    );
    setActiveStatus(next);
    setPasswordMode(null);
    setMessage("Password saved.");
    await refresh();
  }

  async function removePassword(input: {
    currentPassword: string | null;
  }): Promise<void> {
    if (!activeProfile) {
      throw new Error("The active profile is unavailable.");
    }
    const next = await client.removeProfilePassword({
      current_password: input.currentPassword ?? "",
    });
    await platform.syncProfileIdentity(
      activeProfile.id,
      next.display_name,
      next.has_password,
    );
    setActiveStatus(next);
    setPasswordMode(null);
    setMessage("Password removed.");
    await refresh();
  }

  async function deleteProfile(input: {
    confirmName: string;
    currentPassword: string | null;
  }): Promise<void> {
    const target = deleteTarget;
    if (!target) {
      throw new Error("The profile is no longer selected.");
    }
    const wasLast = profiles.length <= 1;
    if (target.active) {
      const prepared = await client.prepareProfileDelete({
        password: activeHasPassword ? input.currentPassword : null,
      });
      await platform.deleteProfile(target.id, prepared.token);
      window.location.reload();
      return;
    }
    const backup = await platform.deleteProfile(target.id, null);
    if (wasLast) {
      window.location.reload();
      return;
    }
    setDeleteTarget(null);
    setMessage(
      backup ? `Profile deleted. Final backup: ${backup}` : "Profile deleted.",
    );
    await refresh();
  }

  async function forgetProfile(): Promise<void> {
    const target = forgetTarget;
    if (!target) {
      throw new Error("The profile is no longer selected.");
    }
    const wasLast = profiles.length <= 1;
    await platform.forgetProfile(target.id);
    if (wasLast) {
      window.location.reload();
      return;
    }
    setForgetTarget(null);
    setMessage("Profile removed from the list.");
    await refresh();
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
      headerActions={
        <HelpButton
          topic="profiles"
          subject="Profiles"
          hint="Switch, create, rename, password-protect, or delete a desktop profile."
        />
      }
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
                  </div>
                  <div className={styles.actions}>
                    {!isActive && !profile.missing ? (
                      <button
                        type="button"
                        className={styles.button}
                        onClick={() => setSwitchTarget(profile)}
                      >
                        Switch
                      </button>
                    ) : null}
                    {!profile.missing ? (
                      <button
                        type="button"
                        className={styles.button}
                        onClick={() => openRename(profile)}
                        disabled={!isActive && profile.locked}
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
                      <>
                        <button
                          type="button"
                          className={styles.button}
                          onClick={() => {
                            setError(null);
                            setMessage(null);
                            setPasswordMode("save");
                          }}
                        >
                          Password…
                        </button>
                        {activeHasPassword ? (
                          <button
                            type="button"
                            className={styles.danger}
                            onClick={() => {
                              setError(null);
                              setMessage(null);
                              setPasswordMode("remove");
                            }}
                          >
                            Remove password…
                          </button>
                        ) : null}
                      </>
                    ) : null}
                    {profile.missing ? (
                      <button
                        type="button"
                        className={styles.danger}
                        onClick={() => {
                          setError(null);
                          setMessage(null);
                          setForgetTarget(profile);
                        }}
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.danger}
                        onClick={() => openDelete(profile)}
                        disabled={!isActive && profile.locked}
                        title={
                          !isActive && profile.locked
                            ? "Open and unlock this profile first."
                            : undefined
                        }
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <button
          type="button"
          className={styles.secondary}
          onClick={openCreate}
        >
          + New profile
        </button>

        <p className={styles.note}>
          Switching restarts the library backend and reloads the workbench. An
          active review is paused first, and unsaved editor drafts are discarded
          after confirmation.
        </p>
      </div>

      {switchTarget ? (
        <ProfileSwitchDialog
          profile={switchTarget}
          hasDirtyEditors={hasDirtyEditors()}
          testId="profile-manager-switch"
          onCancel={() => setSwitchTarget(null)}
          onConfirm={() => switchProfile(switchTarget)}
        />
      ) : null}
      {createOpen ? (
        <ProfileNameDialog
          mode="create"
          testId="profile-manager-create"
          onCancel={() => setCreateOpen(false)}
          onConfirm={createProfile}
        />
      ) : null}
      {renameTarget ? (
        <ProfileNameDialog
          mode="rename"
          initialName={renameTarget.name}
          requiresCurrentPassword={renameTarget.active && activeHasPassword}
          testId="profile-manager-rename"
          onCancel={() => setRenameTarget(null)}
          onConfirm={renameProfile}
        />
      ) : null}
      {passwordMode ? (
        <ProfilePasswordDialog
          mode={passwordMode}
          hasPassword={activeHasPassword}
          passwordMinLength={passwordMinLength}
          testId={
            passwordMode === "save"
              ? "profile-manager-password"
              : "profile-manager-remove-password"
          }
          onCancel={() => setPasswordMode(null)}
          onConfirm={
            passwordMode === "save" ? savePassword : removePassword
          }
        />
      ) : null}
      {deleteTarget ? (
        <ProfileDeleteDialog
          mode="delete"
          profileName={deleteTarget.name}
          isLastProfile={profiles.length <= 1}
          requiresCurrentPassword={deleteTarget.active && activeHasPassword}
          testId="profile-manager-delete"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={deleteProfile}
        />
      ) : null}
      {forgetTarget ? (
        <ProfileRemoveDialog
          profileName={forgetTarget.name}
          testId="profile-manager-remove"
          onCancel={() => setForgetTarget(null)}
          onConfirm={forgetProfile}
        />
      ) : null}
    </FloatingWindow>
  );
}
