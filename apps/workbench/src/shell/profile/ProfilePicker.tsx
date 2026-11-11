import { useEffect, useState } from "react";

import type {
  PlatformAdapter,
  ProfileSummary,
  ProfilesList,
} from "../../platform";
import { hasDirtyEditors } from "../editorDirtyState";
import {
  formatLastUsed,
  profileDeleteWarning,
  profileSwitchWarning,
  sortProfiles,
  validateProfileName,
} from "./profileModel";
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
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [createOpen, setCreateOpen] = useState(initialCreate);
  const [pending, setPending] = useState<ProfileSummary | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ProfileSummary | null>(null);
  const [pendingForget, setPendingForget] = useState<ProfileSummary | null>(null);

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

  async function create(): Promise<void> {
    const problem = validateProfileName(name);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await platform.createProfile(name.trim());
      setName("");
      setCreateOpen(false);
      await refresh();
      setPending(created);
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmSwitch(): Promise<void> {
    if (!pending) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSwitch(pending);
      setPending(null);
      if (mode === "modal") {
        onClose?.();
      }
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete(): Promise<void> {
    if (!pendingDelete) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await platform.deleteProfile(pendingDelete.id, null);
      setPendingDelete(null);
      await refresh();
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmForget(): Promise<void> {
    if (!pendingForget) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await platform.forgetProfile(pendingForget.id);
      setPendingForget(null);
      await refresh();
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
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
        </header>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        {pending ? (
          <section className={styles.warning} role="alertdialog" aria-label="Confirm profile switch">
            <p>{profileSwitchWarning(pending, hasDirtyEditors())}</p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                onClick={() => setPending(null)}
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

        {pendingDelete ? (
          <section
            className={styles.warning}
            role="alertdialog"
            aria-label="Confirm profile deletion"
          >
            <p>{profileDeleteWarning(pendingDelete)}</p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                onClick={() => setPendingDelete(null)}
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

        {pendingForget ? (
          <section
            className={styles.warning}
            role="alertdialog"
            aria-label="Remove missing profile"
          >
            <p>
              Remove “{pendingForget.name}” from the list? Its folder is
              missing, so no data is deleted.
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                onClick={() => setPendingForget(null)}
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
                    disabled={profile.active || profile.missing || busy}
                    onClick={() => setPending(profile)}
                  >
                    {profile.active ? "In use" : "Switch"}
                  </button>
                  {profile.missing ? (
                    <button
                      type="button"
                      className={styles.danger}
                      onClick={() => setPendingForget(profile)}
                      disabled={busy}
                    >
                      Remove
                    </button>
                  ) : !profile.active && !profile.locked ? (
                    <button
                      type="button"
                      className={styles.danger}
                      disabled={busy || profiles.length <= 1}
                      title={
                        profiles.length <= 1
                          ? "Create another profile before deleting the last one."
                          : undefined
                      }
                      onClick={() => setPendingDelete(profile)}
                    >
                      Delete
                    </button>
                  ) : null}
                </div>
              </article>
            ))
          )}
        </div>

        {createOpen ? (
          <section className={styles.create} aria-label="Create a profile">
            <label className={styles.label} htmlFor="new-profile-name">
              New profile name
            </label>
            <div className={styles.createRow}>
              <input
                id="new-profile-name"
                className={styles.input}
                value={name}
                maxLength={200}
                autoFocus
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void create();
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
                  setError(null);
                }}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </section>
        ) : (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              setCreateOpen(true);
              setError(null);
            }}
            disabled={busy}
          >
            Create profile…
          </button>
        )}
      </div>
    </div>
  );
}
