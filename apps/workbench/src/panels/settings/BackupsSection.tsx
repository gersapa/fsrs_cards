import type { BackupOut } from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import styles from "./SettingsPanel.module.css";

function reasonLabel(reason: string): string {
  switch (reason) {
    case "daily":
      return "Daily";
    case "pre-migration":
      return "Before upgrade";
    case "pre-restore":
      return "Before restore";
    default:
      return "Manual";
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function BackupsSection() {
  const { client, platform } = useServices();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [backups, setBackups] = useState<BackupOut[]>([]);
  const [directory, setDirectory] = useState<string | null>(null);
  const [libraryPath, setLibraryPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupOut | null>(null);
  const [needsReload, setNeedsReload] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await client.listBackups();
      setSupported(result.supported);
      setBackups(result.backups);
      setDirectory(result.backup_dir);
      setLibraryPath(result.library_path);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load backups.");
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  async function backupNow() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const entry = await client.createBackup({ reason: "manual" });
      setMessage(`Backup created: ${entry.name}`);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create a backup.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmRestore() {
    if (!restoreTarget) {
      return;
    }
    setRestoreBusy(true);
    setError(null);
    setMessage(null);
    let restoreInvoked = false;
    try {
      await client.createBackup({ reason: "pre-restore" });
      restoreInvoked = true;
      const outcome = await platform.restoreBackup(restoreTarget.name);
      if (outcome.restored) {
        window.location.reload();
        return;
      }
      setMessage(outcome.message);
      setNeedsReload(outcome.backendRestarted);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Restore failed.");
      if (restoreInvoked) {
        setNeedsReload(true);
      }
    } finally {
      setRestoreBusy(false);
    }
  }

  return (
    <section className={styles.block} data-testid="settings-backups">
      <h2>Data &amp; backups</h2>
      <p className={styles.hint}>
        Backups are complete copies of the desktop library. They are created before schema
        upgrades, once per launch day, and whenever you ask. Restoring a backup replaces the
        current library and restarts the app.
      </p>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}

      {supported === null ? (
        <p className={styles.hint}>Loading backups…</p>
      ) : supported === false ? (
        <p className={styles.hint}>
          Backups are available for the desktop SQLite library. Hosted PostgreSQL deployments
          should use pg_dump/pg_restore.
        </p>
      ) : (
        <>
          <div className={styles.actions}>
            <button
              className={styles.primary}
              data-testid="backup-now"
              disabled={busy || restoreBusy || needsReload}
              onClick={() => void backupNow()}
              type="button"
            >
              {busy ? "Backing up…" : "Back up now"}
            </button>
            <button
              className={styles.ghost}
              data-testid="backup-refresh"
              disabled={busy || restoreBusy}
              onClick={() => void load()}
              type="button"
            >
              Refresh
            </button>
            {directory ? (
              <button
                className={styles.ghost}
                data-testid="backup-reveal"
                disabled={busy || restoreBusy}
                onClick={() => void platform.revealPath(directory)}
                type="button"
              >
                Reveal backups folder
              </button>
            ) : null}
            {needsReload ? (
              <button
                className={styles.danger}
                data-testid="backup-reload"
                onClick={() => window.location.reload()}
                type="button"
              >
                Reload app
              </button>
            ) : null}
          </div>

          {libraryPath ? (
            <p className={styles.hint}>Library: {libraryPath}</p>
          ) : null}
          {directory ? <p className={styles.hint}>Backups: {directory}</p> : null}

          {backups.length === 0 ? (
            <p className={styles.hint}>No backups yet.</p>
          ) : (
            <div className={styles.backupList} data-testid="backup-list">
              {backups.map((entry) => (
                <div className={styles.backupRow} key={entry.name}>
                  <div className={styles.backupMeta}>
                    <span className={styles.backupName}>{entry.name}</span>
                    <span>
                      {reasonLabel(entry.reason)} · {formatTime(entry.created_at)} ·{" "}
                      {formatSize(entry.size_bytes)} · schema {entry.schema_version ?? "?"}
                    </span>
                  </div>
                  {platform.canRestoreBackups && !needsReload ? (
                    <button
                      className={styles.ghost}
                      disabled={busy || restoreBusy}
                      onClick={() => {
                        setRestoreTarget(entry);
                        setError(null);
                        setMessage(null);
                      }}
                      type="button"
                    >
                      Restore
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {restoreTarget ? (
            <div className={styles.warning} role="alert">
              <p>
                Restore <strong>{restoreTarget.name}</strong>? The current library will be
                replaced and the app will restart. A pre-restore backup is created first.
              </p>
              <div className={styles.actions}>
                <button
                  className={styles.danger}
                  data-testid="backup-confirm-restore"
                  disabled={restoreBusy}
                  onClick={() => void confirmRestore()}
                  type="button"
                >
                  {restoreBusy ? "Restoring…" : "Confirm restore"}
                </button>
                <button
                  className={styles.ghost}
                  data-testid="backup-cancel-restore"
                  disabled={restoreBusy}
                  onClick={() => setRestoreTarget(null)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
