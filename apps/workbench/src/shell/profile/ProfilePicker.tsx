import { useEffect, useState } from "react";

import type {
  PlatformAdapter,
  ProfileSummary,
  ProfilesList,
} from "../../platform";
import { hasDirtyEditors } from "../editorDirtyState";
import { helpUrl } from "../help";
import { ProfileDeleteDialog } from "./ProfileDeleteDialog";
import { ProfileNameDialog } from "./ProfileNameDialog";
import { ProfileRemoveDialog } from "./ProfileRemoveDialog";
import { ProfileSwitchDialog } from "./ProfileSwitchDialog";
import { formatLastUsed, sortProfiles } from "./profileModel";
import styles from "./ProfilePicker.module.css";

export interface ProfilePickerProps {
  platform: PlatformAdapter;
  mode: "full" | "modal";
  initialCreate?: boolean;
  onClose?: () => void;
  onSwitch: (profile: ProfileSummary) => Promise<void> | void;
}

/**
 * Lists the desktop profiles. Full-screen mode is used when no profile is
 * active; modal mode is opened from the command palette or Settings.
 */
export function ProfilePicker({
  platform,
  mode,
  initialCreate = false,
  onClose,
  onSwitch,
}: ProfilePickerProps) {
  const [list, setList] = useState<ProfilesList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(initialCreate);
  const [switchTarget, setSwitchTarget] = useState<ProfileSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProfileSummary | null>(null);
  const [forgetTarget, setForgetTarget] = useState<ProfileSummary | null>(null);

  async function refresh(): Promise<void> {
    try {
      setList(await platform.listProfiles());
      setError(null);
    } catch (caught) {
      setError(String(caught));
    }
  }

  useEffect(() => {
    void refresh();
    // The platform adapter is stable for the app lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);

  async function createProfile(input: { name: string }): Promise<void> {
    const created = await platform.createProfile(input.name);
    setCreateOpen(false);
    await refresh();
    setSwitchTarget(created);
  }

  async function switchProfile(target: ProfileSummary): Promise<void> {
    await onSwitch(target);
    setSwitchTarget(null);
    if (mode === "modal") {
      onClose?.();
    }
  }

  async function deleteProfile(): Promise<void> {
    const target = deleteTarget;
    if (!target) {
      throw new Error("The profile is no longer selected.");
    }
    await platform.deleteProfile(target.id, null);
    if (mode === "full") {
      window.location.reload();
      return;
    }
    setDeleteTarget(null);
    await refresh();
  }

  async function forgetProfile(): Promise<void> {
    const target = forgetTarget;
    if (!target) {
      throw new Error("The profile is no longer selected.");
    }
    await platform.forgetProfile(target.id);
    if (mode === "full") {
      window.location.reload();
      return;
    }
    setForgetTarget(null);
    await refresh();
  }

  const profiles = list ? sortProfiles(list) : [];
  const overlayClass = mode === "full" ? styles.screen : styles.backdrop;

  return (
    <div
      className={overlayClass}
      onPointerDown={(event) => {
        if (
          mode === "modal" &&
          event.target === event.currentTarget &&
          onClose
        ) {
          onClose();
        }
      }}
    >
      <div
        className={styles.card}
        role="dialog"
        aria-modal={mode === "modal"}
        aria-label="Choose a profile"
      >
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>Choose a profile</h1>
            <p className={styles.subtitle}>
              Profiles keep separate cards, settings, and backups on this
              computer.
            </p>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.help}
              onClick={() => void platform.openExternal(helpUrl("profiles"))}
            >
              Help
            </button>
            {mode === "modal" && onClose ? (
              <button
                type="button"
                className={styles.close}
                aria-label="Close profile picker"
                onClick={onClose}
              >
                ×
              </button>
            ) : null}
          </div>
        </header>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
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
            profiles.map((profile) => (
              <article
                key={profile.id}
                className={`${styles.row} ${
                  profile.active ? styles.rowActive : ""
                }`}
              >
                <div className={styles.identity}>
                  <span className={styles.name}>{profile.name}</span>
                  <span className={styles.meta}>
                    {formatLastUsed(profile.lastUsedAt)}
                  </span>
                  <span className={styles.badges}>
                    {profile.active ? (
                      <span className={styles.badge}>Current</span>
                    ) : null}
                    {profile.locked ? (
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
                  <button
                    type="button"
                    className={styles.button}
                    disabled={profile.active || profile.missing}
                    onClick={() => setSwitchTarget(profile)}
                  >
                    {profile.active ? "In use" : "Switch"}
                  </button>
                  {profile.missing ? (
                    <button
                      type="button"
                      className={styles.danger}
                      onClick={() => setForgetTarget(profile)}
                    >
                      Remove
                    </button>
                  ) : !profile.active && !profile.locked ? (
                    <button
                      type="button"
                      className={styles.danger}
                      onClick={() => setDeleteTarget(profile)}
                    >
                      Delete
                    </button>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </div>

        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            setCreateOpen(true);
            setError(null);
          }}
        >
          Create profile…
        </button>
      </div>

      {switchTarget ? (
        <ProfileSwitchDialog
          profile={switchTarget}
          hasDirtyEditors={hasDirtyEditors()}
          testId="profile-picker-switch"
          onCancel={() => setSwitchTarget(null)}
          onConfirm={() => switchProfile(switchTarget)}
        />
      ) : null}
      {createOpen ? (
        <ProfileNameDialog
          mode="create"
          testId="profile-picker-create"
          onCancel={() => setCreateOpen(false)}
          onConfirm={createProfile}
        />
      ) : null}
      {deleteTarget ? (
        <ProfileDeleteDialog
          mode="delete"
          profileName={deleteTarget.name}
          isLastProfile={profiles.length <= 1}
          requireTypedName={false}
          testId="profile-picker-delete"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={deleteProfile}
        />
      ) : null}
      {forgetTarget ? (
        <ProfileRemoveDialog
          profileName={forgetTarget.name}
          testId="profile-picker-remove"
          onCancel={() => setForgetTarget(null)}
          onConfirm={forgetProfile}
        />
      ) : null}
    </div>
  );
}
