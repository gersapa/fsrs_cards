import type { FsrsCardsClient, ProfileStatusOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

import type { PlatformAdapter } from "../../platform";
import { HelpButton } from "../../shell/HelpButton";
import { ProfileDeleteDialog } from "../../shell/profile/ProfileDeleteDialog";
import { ProfileNameDialog } from "../../shell/profile/ProfileNameDialog";
import { ProfilePasswordDialog } from "../../shell/profile/ProfilePasswordDialog";
import { profileErrorText } from "../../shell/profile/profileModel";
import styles from "./SettingsPanel.module.css";

export interface ProfileSettingsSectionProps {
  client: FsrsCardsClient;
  platform: PlatformAdapter;
}

/** Desktop-local profile name and optional password. */
export function ProfileSettingsSection({
  client,
  platform,
}: ProfileSettingsSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const [status, setStatus] = useState<ProfileStatusOut | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [passwordMode, setPasswordMode] = useState<"save" | "remove" | null>(
    null,
  );
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteProfileId, setDeleteProfileId] = useState<string | null>(null);
  const [deleteIsLast, setDeleteIsLast] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await client.getProfileStatus();
      setStatus(next);
      setError(null);
    } catch (caught) {
      setError(profileErrorText(caught));
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  async function syncRegistry(next: ProfileStatusOut): Promise<void> {
    if (!platform.canManageProfiles) {
      return;
    }
    try {
      const profiles = await platform.listProfiles();
      const active = profiles.profiles.find((profile) => profile.active);
      if (active) {
        await platform.syncProfileIdentity(
          active.id,
          next.display_name,
          next.has_password,
        );
      }
    } catch {
      // The library is authoritative; the picker hint refreshes on the next
      // boot even when this best-effort registry update fails.
    }
  }

  async function renameProfile(input: {
    name: string;
    currentPassword: string | null;
  }): Promise<void> {
    if (!status) {
      throw new Error("The profile status is unavailable.");
    }
    const next = await client.renameProfile({
      name: input.name,
      current_password: status.has_password ? input.currentPassword : null,
    });
    setStatus(next);
    await syncRegistry(next);
    setRenameOpen(false);
    setMessage("Profile name saved.");
  }

  async function savePassword(input: {
    currentPassword: string | null;
    newPassword: string | null;
  }): Promise<void> {
    if (!status) {
      throw new Error("The profile status is unavailable.");
    }
    if (!input.newPassword) {
      throw new Error("Enter a new password.");
    }
    const next = await client.setProfilePassword({
      current_password: status.has_password ? input.currentPassword : null,
      new_password: input.newPassword,
    });
    setStatus(next);
    await syncRegistry(next);
    setPasswordMode(null);
    setMessage(
      next.has_password
        ? "Password saved. This profile locks on the next start or switch."
        : "Password saved.",
    );
  }

  async function removePassword(input: {
    currentPassword: string | null;
  }): Promise<void> {
    if (!status?.has_password) {
      throw new Error("This profile has no password.");
    }
    const next = await client.removeProfilePassword({
      current_password: input.currentPassword ?? "",
    });
    setStatus(next);
    await syncRegistry(next);
    setPasswordMode(null);
    setMessage("Password removed. This profile opens without a prompt.");
  }

  async function openDelete(): Promise<void> {
    setError(null);
    try {
      const profiles = await platform.listProfiles();
      const active = profiles.profiles.find((profile) => profile.active);
      if (!active) {
        setError("The active profile is not in the registry.");
        return;
      }
      setDeleteProfileId(active.id);
      setDeleteIsLast(profiles.profiles.length <= 1);
      setDeleteDialogOpen(true);
    } catch (caught) {
      setError(profileErrorText(caught));
    }
  }

  async function deleteProfile(input: {
    confirmName: string;
    currentPassword: string | null;
  }): Promise<void> {
    if (!status || !deleteProfileId) {
      throw new Error("The profile is no longer available.");
    }
    const prepared = await client.prepareProfileDelete({
      password: status.has_password ? input.currentPassword : null,
    });
    await platform.deleteProfile(deleteProfileId, prepared.token);
    window.location.reload();
  }

  if (!status) {
    return (
      <section className={styles.block}>
        <h2>
          Profile{" "}
          <HelpButton
            topic="profiles"
            subject="Profile"
            hint="Name, password, and this desktop profile."
          />
        </h2>
        <p className={styles.hint}>
          {error ?? "Loading the desktop profile…"}
        </p>
      </section>
    );
  }

  return (
    <section className={styles.block} ref={rootRef}>
      <h2>
        Profile{" "}
        <HelpButton
          topic="profiles"
          subject="Profile"
          hint="Name, password, and this desktop profile."
        />
      </h2>
      <p className={styles.hint}>
        This profile has its own cards, settings, and backups. Switching
        profiles restarts the library backend and reloads the workbench.
      </p>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      <p className={styles.hint}>
        Current name: <strong>{status.display_name}</strong>
      </p>
      <div className={styles.row}>
        <button
          className={styles.primary}
          type="button"
          onClick={() => {
            setError(null);
            setMessage(null);
            setRenameOpen(true);
          }}
        >
          Rename profile…
        </button>
      </div>

      <p className={styles.hint}>
        {status.has_password ? "Password set." : "No password set."}
      </p>
      <div className={styles.row}>
        <button
          className={styles.primary}
          type="button"
          onClick={() => {
            setError(null);
            setMessage(null);
            setPasswordMode("save");
          }}
        >
          {status.has_password ? "Change password…" : "Set password…"}
        </button>
        {status.has_password ? (
          <button
            className={styles.danger}
            type="button"
            onClick={() => {
              setError(null);
              setMessage(null);
              setPasswordMode("remove");
            }}
          >
            Remove password…
          </button>
        ) : null}
      </div>

      <p className={styles.hint}>
        At least {status.password_min_length} characters. The password prevents
        someone using this desktop from opening the profile. It does not encrypt
        the library files on disk, and there is no recovery if it is forgotten;
        existing backups are the recovery path.
      </p>

      <section className={styles.block}>
        <h2>Delete this profile</h2>
        <p className={styles.hint}>
          A final portable backup is written outside the profile, then the
          profile folder and any backups stored inside it are removed. External
          or shared-folder backups remain. If this is the last profile, a new
          empty Default profile is created and opened.
        </p>
        <button
          className={styles.danger}
          type="button"
          onClick={() => void openDelete()}
        >
          Delete this profile…
        </button>
      </section>

      {renameOpen ? (
        <ProfileNameDialog
          mode="rename"
          initialName={status.display_name}
          requiresCurrentPassword={status.has_password}
          container={rootRef.current}
          testId="profile-settings-rename"
          onCancel={() => setRenameOpen(false)}
          onConfirm={renameProfile}
        />
      ) : null}
      {passwordMode ? (
        <ProfilePasswordDialog
          mode={passwordMode}
          hasPassword={status.has_password}
          passwordMinLength={status.password_min_length}
          container={rootRef.current}
          testId={
            passwordMode === "save"
              ? "profile-settings-password"
              : "profile-settings-remove-password"
          }
          onCancel={() => setPasswordMode(null)}
          onConfirm={
            passwordMode === "save" ? savePassword : removePassword
          }
        />
      ) : null}
      {deleteDialogOpen && deleteProfileId ? (
        <ProfileDeleteDialog
          mode="delete"
          profileName={status.display_name}
          isLastProfile={deleteIsLast}
          requiresCurrentPassword={status.has_password}
          container={rootRef.current}
          testId="profile-settings-delete"
          onCancel={() => setDeleteDialogOpen(false)}
          onConfirm={deleteProfile}
        />
      ) : null}
    </section>
  );
}
