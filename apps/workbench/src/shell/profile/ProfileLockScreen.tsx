import { useState } from "react";
import {
  FsrsCardsApiError,
  type FsrsCardsClient,
  type ProfileStatusOut,
} from "@fsrs-cards/api-client";

import { ProfileDeleteDialog } from "./ProfileDeleteDialog";
import styles from "./ProfileLockScreen.module.css";

export interface ProfileLockScreenProps {
  client: FsrsCardsClient;
  status: ProfileStatusOut;
  profileId: string | null;
  profilesManaged: boolean;
  onUnlocked: () => void;
  onChooseProfile: () => Promise<void> | void;
  onErase: (confirmName: string) => Promise<void> | void;
}

function unlockError(error: unknown): string {
  if (error instanceof FsrsCardsApiError) {
    if (error.status === 429) {
      return "Too many attempts. Try again in a few minutes.";
    }
    return error.status >= 500
      ? "Something went wrong. Try again."
      : error.message;
  }
  return String(error);
}

/** Flow A: a protected profile locks on every start/restart. */
export function ProfileLockScreen({
  client,
  status,
  profileId,
  profilesManaged,
  onUnlocked,
  onChooseProfile,
  onErase,
}: ProfileLockScreenProps) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [eraseOpen, setEraseOpen] = useState(false);

  async function unlock(): Promise<void> {
    if (!password) {
      setError("Enter the profile password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.unlockProfile({ password });
      onUnlocked();
    } catch (caught) {
      setError(unlockError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function chooseProfile(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await onChooseProfile();
    } catch (caught) {
      setError(String(caught));
      setBusy(false);
    }
  }

  async function erase(confirmName: string): Promise<void> {
    if (!profileId) {
      throw new Error("The profile identity is unavailable.");
    }
    await onErase(confirmName);
  }

  return (
    <div className={styles.screen} role="dialog" aria-modal="true" aria-label="Unlock profile">
      <div className={styles.card}>
        <p className={styles.eyebrow}>FSRS Cards</p>
        <h1 className={styles.title}>{status.display_name} is locked</h1>
        <p className={styles.subtitle}>
          Enter this profile&apos;s password to open its cards, settings, and
          backups.
        </p>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <label className={styles.label} htmlFor="profile-password">
          Password
        </label>
        <input
          id="profile-password"
          className={styles.input}
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void unlock();
            }
          }}
        />

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            onClick={() => void unlock()}
            disabled={busy}
          >
            {busy ? "Unlocking…" : "Unlock"}
          </button>
          {profilesManaged ? (
            <button
              type="button"
              className={styles.link}
              onClick={() => void chooseProfile()}
              disabled={busy}
            >
              Choose another profile
            </button>
          ) : null}
        </div>

        <p className={styles.note}>
          The password protects app access. It does not encrypt the library
          files on disk.
        </p>

        {profilesManaged && profileId ? (
          <div className={styles.erase}>
            <button
              type="button"
              className={styles.linkDanger}
              onClick={() => setEraseOpen(true)}
            >
              Forgot the password?
            </button>
          </div>
        ) : null}
      </div>

      {eraseOpen && profileId ? (
        <ProfileDeleteDialog
          mode="erase"
          profileName={status.display_name}
          testId="profile-lock-erase"
          onCancel={() => setEraseOpen(false)}
          onConfirm={(input) => erase(input.confirmName)}
        />
      ) : null}
    </div>
  );
}
