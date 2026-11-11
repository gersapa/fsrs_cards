import type { FsrsCardsClient, ProfileStatusOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import type { PlatformAdapter } from "../../platform";
import styles from "./SettingsPanel.module.css";

export interface ProfileSettingsSectionProps {
  client: FsrsCardsClient;
  platform: PlatformAdapter;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Desktop-local profile name and optional password. */
export function ProfileSettingsSection({
  client,
  platform,
}: ProfileSettingsSectionProps) {
  const [status, setStatus] = useState<ProfileStatusOut | null>(null);
  const [name, setName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteProfileId, setDeleteProfileId] = useState<string | null>(null);
  const [deleteName, setDeleteName] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBackup, setDeleteBackup] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await client.getProfileStatus();
      setStatus(next);
      setName(next.display_name);
      setError(null);
    } catch (caught) {
      setError(errorText(caught));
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

  async function rename(): Promise<void> {
    if (!status) {
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a profile name.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.renameProfile({
        name: trimmed,
        current_password: status.has_password ? currentPassword : null,
      });
      setStatus(next);
      setName(next.display_name);
      setCurrentPassword("");
      await syncRegistry(next);
      setMessage("Profile name saved.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(): Promise<void> {
    if (!status) {
      return;
    }
    if (newPassword.length < status.password_min_length) {
      setError(
        `Passwords must be at least ${status.password_min_length} characters.`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.setProfilePassword({
        current_password: status.has_password ? currentPassword : null,
        new_password: newPassword,
      });
      setStatus(next);
      setCurrentPassword("");
      setNewPassword("");
      await syncRegistry(next);
      setMessage(
        next.has_password
          ? "Password saved. This profile locks on the next start or switch."
          : "Password saved.",
      );
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function removePassword(): Promise<void> {
    if (!status?.has_password) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await client.removeProfilePassword({
        current_password: currentPassword,
      });
      setStatus(next);
      setCurrentPassword("");
      setNewPassword("");
      await syncRegistry(next);
      setMessage("Password removed. This profile opens without a prompt.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function openDelete(): Promise<void> {
    setDeleteError(null);
    setDeleteBackup(null);
    setDeleteName("");
    setDeletePassword("");
    try {
      const profiles = await platform.listProfiles();
      const active = profiles.profiles.find((profile) => profile.active);
      if (!active) {
        setDeleteError("The active profile is not in the registry.");
        return;
      }
      if (profiles.profiles.length <= 1) {
        setDeleteError("Create another profile before deleting the last one.");
        return;
      }
      setDeleteProfileId(active.id);
      setDeleteOpen(true);
    } catch (caught) {
      setDeleteError(errorText(caught));
    }
  }

  async function deleteProfile(): Promise<void> {
    if (!status || !deleteProfileId) {
      return;
    }
    if (deleteName.trim() !== status.display_name) {
      setDeleteError("Type the profile name exactly to delete it.");
      return;
    }
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const prepared = await client.prepareProfileDelete({
        password: status.has_password ? deletePassword : null,
      });
      setDeleteBackup(prepared.backup_path);
      await platform.deleteProfile(deleteProfileId, prepared.token);
      window.location.reload();
    } catch (caught) {
      setDeleteError(errorText(caught));
      setDeleteBusy(false);
    }
  }

  if (!status) {
    return (
      <section className={styles.block}>
        <h2>Profile</h2>
        <p className={styles.hint}>
          {error ?? "Loading the desktop profile…"}
        </p>
      </section>
    );
  }

  return (
    <section className={styles.block}>
      <h2>Profile</h2>
      <p className={styles.hint}>
        This profile has its own cards, settings, and backups. Switching
        profiles restarts the app.
      </p>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      <div className={styles.row}>
        <label>
          Profile name
          <input
            value={name}
            maxLength={200}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {status.has_password ? (
          <label>
            Current password
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
        ) : null}
        <button
          className={styles.primary}
          type="button"
          onClick={() => void rename()}
          disabled={busy}
        >
          Save name
        </button>
      </div>

      <div className={styles.row}>
        <label>
          {status.has_password ? "New password" : "Set a password"}
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </label>
        <button
          className={styles.primary}
          type="button"
          onClick={() => void savePassword()}
          disabled={busy}
        >
          {status.has_password ? "Change password" : "Set password"}
        </button>
        {status.has_password ? (
          <button
            className={styles.ghost}
            type="button"
            onClick={() => void removePassword()}
            disabled={busy}
          >
            Remove password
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
          or shared-folder backups remain.
        </p>
        {deleteOpen ? (
          <>
            <p className={styles.hint}>
              Type <strong>{status.display_name}</strong> to confirm.
            </p>
            <div className={styles.row}>
              <label>
                Profile name
                <input
                  value={deleteName}
                  onChange={(event) => setDeleteName(event.target.value)}
                  disabled={deleteBusy}
                />
              </label>
              {status.has_password ? (
                <label>
                  Current password
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(event) => setDeletePassword(event.target.value)}
                    disabled={deleteBusy}
                  />
                </label>
              ) : null}
              <button
                className={styles.danger}
                type="button"
                onClick={() => void deleteProfile()}
                disabled={deleteBusy}
              >
                {deleteBusy ? "Deleting…" : "Delete this profile"}
              </button>
              <button
                className={styles.ghost}
                type="button"
                onClick={() => {
                  setDeleteOpen(false);
                  setDeleteError(null);
                  setDeleteBackup(null);
                }}
                disabled={deleteBusy}
              >
                Cancel
              </button>
            </div>
            {deleteBackup ? (
              <p className={styles.hint}>Final backup: {deleteBackup}</p>
            ) : null}
            {deleteError ? (
              <p className={styles.error} role="alert">
                {deleteError}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <button
              className={styles.danger}
              type="button"
              onClick={() => void openDelete()}
            >
              Delete this profile…
            </button>
            {deleteError ? (
              <p className={styles.error} role="alert">
                {deleteError}
              </p>
            ) : null}
          </>
        )}
      </section>
    </section>
  );
}
