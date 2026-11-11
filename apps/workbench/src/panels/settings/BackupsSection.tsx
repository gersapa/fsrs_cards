import {
  FsrsCardsApiError,
  type BackupOut,
  type BackupSettingsOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import type { BackupMediaFormat } from "../../platform";
import { baseName } from "./backupFileModel";
import styles from "./SettingsPanel.module.css";

const MIN_INTERVAL = 5;
const MAX_INTERVAL = 240;
const MIN_RECENT = 1;
const MAX_RECENT = 100;
const MAX_DAILY = 365;
const MAX_WEEKLY = 104;
const MAX_MONTHLY = 120;

interface SettingsDraft {
  interval: string;
  recent: string;
  daily: string;
  weekly: string;
  monthly: string;
}

const DEFAULT_DRAFT: SettingsDraft = {
  interval: "30",
  recent: "10",
  daily: "7",
  weekly: "4",
  monthly: "6",
};

interface RestoreTarget {
  name: string;
  path: string;
  schemaVersion: number | null;
  mediaFormat: BackupMediaFormat;
  mediaBlobCount: number | null;
  libraryId: string | null;
  isFolder: boolean;
}

function reasonLabel(reason: string): string {
  switch (reason) {
    case "auto":
      return "Automatic";
    case "daily":
      return "Daily";
    case "pre-migration":
      return "Before upgrade";
    case "pre-restore":
      return "Before restore";
    case "manual":
      return "Manual";
    default:
      return reason;
  }
}

function tierLabel(tier: string): string {
  return tier.charAt(0).toUpperCase() + tier.slice(1);
}

function mediaLabel(format: BackupMediaFormat, count: number | null): string {
  if (format === "none") {
    return "no image backup";
  }
  if (format === "legacy") {
    return "images inside the media database";
  }
  return count === null ? "images unknown" : `images: ${count}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function messageFor(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
}

export function BackupsSection() {
  const { client, platform } = useServices();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [backups, setBackups] = useState<BackupOut[]>([]);
  const [directory, setDirectory] = useState<string | null>(null);
  const [libraryPath, setLibraryPath] = useState<string | null>(null);
  const [diskUsage, setDiskUsage] = useState(0);
  const [settings, setSettings] = useState<BackupSettingsOut | null>(null);
  const [draft, setDraft] = useState<SettingsDraft>(DEFAULT_DRAFT);
  const [busy, setBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<RestoreTarget | null>(null);
  const [overwriteCopy, setOverwriteCopy] = useState<string | null>(null);
  const [needsReload, setNeedsReload] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await client.listBackups();
      setSupported(result.supported);
      setBackups(result.backups);
      setDirectory(result.backup_dir);
      setLibraryPath(result.library_path);
      setDiskUsage(result.disk_usage_bytes ?? 0);
      setSettings(result.settings ?? null);
      if (result.settings) {
        setDraft({
          interval: String(result.settings.auto_interval_minutes),
          recent: String(result.settings.recent_count),
          daily: String(result.settings.daily_count),
          weekly: String(result.settings.weekly_count),
          monthly: String(result.settings.monthly_count),
        });
      }
      setError(null);
    } catch (caught) {
      setError(messageFor(caught, "Could not load backups."));
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const interval = Number(draft.interval);
  const recent = Number(draft.recent);
  const daily = Number(draft.daily);
  const weekly = Number(draft.weekly);
  const monthly = Number(draft.monthly);
  const settingsValid =
    Number.isInteger(interval) &&
    interval >= MIN_INTERVAL &&
    interval <= MAX_INTERVAL &&
    Number.isInteger(recent) &&
    recent >= MIN_RECENT &&
    recent <= MAX_RECENT &&
    Number.isInteger(daily) &&
    daily >= 0 &&
    daily <= MAX_DAILY &&
    Number.isInteger(weekly) &&
    weekly >= 0 &&
    weekly <= MAX_WEEKLY &&
    Number.isInteger(monthly) &&
    monthly >= 0 &&
    monthly <= MAX_MONTHLY;
  const settingsChanged =
    settings !== null &&
    (interval !== settings.auto_interval_minutes ||
      recent !== settings.recent_count ||
      daily !== settings.daily_count ||
      weekly !== settings.weekly_count ||
      monthly !== settings.monthly_count);

  async function backupNow() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const entry = await client.createBackup({ reason: "manual" });
      setMessage(`Backup created: ${entry.name}`);
      await load();
    } catch (caught) {
      setError(messageFor(caught, "Could not create a backup."));
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings(nextDirectory: string | null) {
    if (!settingsValid) {
      setError("Check the backup interval and tier counts.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await client.updateBackupSettings({
        directory: nextDirectory,
        auto_interval_minutes: interval,
        recent_count: recent,
        daily_count: daily,
        weekly_count: weekly,
        monthly_count: monthly,
      });
      setMessage(
        updated.pruned_count > 0
          ? `Backup settings saved; removed ${updated.pruned_count} older backup${
              updated.pruned_count === 1 ? "" : "s"
            }.`
          : "Backup settings saved.",
      );
      await load();
    } catch (caught) {
      setError(messageFor(caught, "Could not save backup settings."));
    } finally {
      setBusy(false);
    }
  }

  async function chooseFolder() {
    setError(null);
    setMessage(null);
    try {
      const folder = await platform.chooseBackupFolder();
      if (folder) {
        await saveSettings(folder);
      }
    } catch (caught) {
      setError(messageFor(caught, "Could not choose a backup folder."));
    }
  }

  async function saveCopy(overwrite: boolean, destination?: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    let target = destination;
    try {
      if (!target) {
        const chosen = await platform.chooseBackupFolder();
        if (!chosen) {
          return;
        }
        target = chosen;
      }
      const result = await client.exportBackup({
        destination: target,
        overwrite,
      });
      setOverwriteCopy(null);
      setMessage(`Backup copy saved: ${result.path}`);
    } catch (caught) {
      if (
        !overwrite &&
        caught instanceof FsrsCardsApiError &&
        caught.status === 409
      ) {
        setOverwriteCopy(target ?? null);
        return;
      }
      setError(messageFor(caught, "Could not save the backup copy."));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRestorePath(name: string, path: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    setRestoreTarget(null);
    try {
      const validation = await client.validateBackup({ path });
      if (!validation.valid) {
        setError(validation.error ?? "This backup is not usable.");
        return;
      }
      setRestoreTarget({
        name,
        path,
        schemaVersion: validation.schema_version,
        mediaFormat: validation.media_format ?? "none",
        mediaBlobCount: validation.media_blob_count ?? null,
        libraryId: validation.library_id ?? null,
        isFolder: validation.is_folder ?? false,
      });
    } catch (caught) {
      setError(messageFor(caught, "Could not check the backup."));
    } finally {
      setBusy(false);
    }
  }

  async function restoreFromFile() {
    setError(null);
    setMessage(null);
    try {
      const path = await platform.chooseBackupFile();
      if (path) {
        await confirmRestorePath(baseName(path), path);
      }
    } catch (caught) {
      setError(messageFor(caught, "Could not choose a backup file."));
    }
  }

  async function restoreFromFolder() {
    setError(null);
    setMessage(null);
    try {
      const path = await platform.chooseBackupFolder();
      if (path) {
        await confirmRestorePath(baseName(path), path);
      }
    } catch (caught) {
      setError(messageFor(caught, "Could not choose a backup folder."));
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
      const outcome = await platform.restoreBackup(restoreTarget.path, {
        expectMedia: restoreTarget.mediaFormat,
        isFolder: restoreTarget.isFolder,
        expectedLibraryId: restoreTarget.libraryId,
      });
      if (outcome.restored) {
        window.location.reload();
        return;
      }
      setMessage(outcome.message);
      setNeedsReload(outcome.backendRestarted);
    } catch (caught) {
      setError(messageFor(caught, "Restore failed."));
      if (restoreInvoked) {
        setNeedsReload(true);
      }
    } finally {
      setRestoreBusy(false);
    }
  }

  return (
    <section className={styles.block} data-testid="settings-backups">
      <h2>Library backups</h2>
      <p className={styles.hint}>
        Backups are complete copies of the desktop library. They are created before
        schema upgrades, once per launch day, and whenever you ask. Restoring a backup
        replaces the current library and restarts the app.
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

          {settings ? (
            <div className={styles.block} data-testid="backup-settings">
              <h3>Backup settings</h3>
              <p className={styles.hint}>
                Changing the folder affects future backups; existing backups stay where
                they are. Automatic snapshots run while the app is open. Daily, weekly,
                and monthly tiers share files with the recent snapshots; manual and
                before-restore backups are never auto-deleted.
              </p>
              <div className={styles.labels}>
                <label className={styles.threshold}>
                  Snapshot every
                  <input
                    data-testid="backup-interval"
                    max={MAX_INTERVAL}
                    min={MIN_INTERVAL}
                    onChange={(event) =>
                      setDraft({ ...draft, interval: event.target.value })
                    }
                    step={1}
                    type="number"
                    value={draft.interval}
                  />
                  minutes
                </label>
                <label className={styles.threshold}>
                  Keep recent
                  <input
                    data-testid="backup-recent"
                    max={MAX_RECENT}
                    min={MIN_RECENT}
                    onChange={(event) =>
                      setDraft({ ...draft, recent: event.target.value })
                    }
                    step={1}
                    type="number"
                    value={draft.recent}
                  />
                </label>
                <label className={styles.threshold}>
                  Daily
                  <input
                    data-testid="backup-daily"
                    max={MAX_DAILY}
                    min={0}
                    onChange={(event) =>
                      setDraft({ ...draft, daily: event.target.value })
                    }
                    step={1}
                    type="number"
                    value={draft.daily}
                  />
                </label>
                <label className={styles.threshold}>
                  Weekly
                  <input
                    data-testid="backup-weekly"
                    max={MAX_WEEKLY}
                    min={0}
                    onChange={(event) =>
                      setDraft({ ...draft, weekly: event.target.value })
                    }
                    step={1}
                    type="number"
                    value={draft.weekly}
                  />
                </label>
                <label className={styles.threshold}>
                  Monthly
                  <input
                    data-testid="backup-monthly"
                    max={MAX_MONTHLY}
                    min={0}
                    onChange={(event) =>
                      setDraft({ ...draft, monthly: event.target.value })
                    }
                    step={1}
                    type="number"
                    value={draft.monthly}
                  />
                </label>
              </div>
              <p className={styles.hint}>
                Keeping up to {settings.recent_count} recent ·{" "}
                {settings.daily_count} daily · {settings.weekly_count} weekly ·{" "}
                {settings.monthly_count} monthly
                {diskUsage > 0 ? ` · ${formatSize(diskUsage)} in backups` : ""}
              </p>
              <div className={styles.actions}>
                <button
                  className={styles.primary}
                  data-testid="backup-save-settings"
                  disabled={
                    busy ||
                    restoreBusy ||
                    !settingsValid ||
                    !settingsChanged
                  }
                  onClick={() => void saveSettings(settings.directory)}
                  type="button"
                >
                  Save settings
                </button>
                {platform.canManageBackupFiles ? (
                  <>
                    <button
                      className={styles.ghost}
                      data-testid="backup-choose-folder"
                      disabled={busy || restoreBusy}
                      onClick={() => void chooseFolder()}
                      type="button"
                    >
                      Choose folder…
                    </button>
                    <button
                      className={styles.ghost}
                      data-testid="backup-use-default"
                      disabled={busy || restoreBusy || settings.directory === null}
                      onClick={() => void saveSettings(null)}
                      type="button"
                    >
                      Use default folder
                    </button>
                  </>
                ) : null}
              </div>
              {settings.directory_available === false ? (
                <p className={styles.warning} role="alert">
                  The chosen backup folder is not available. Choose another folder or
                  use the default folder before backing up.
                </p>
              ) : null}
            </div>
          ) : null}

          {platform.canManageBackupFiles ? (
            <div className={styles.actions}>
              <button
                className={styles.ghost}
                data-testid="backup-save-copy"
                disabled={busy || restoreBusy || needsReload}
                onClick={() => void saveCopy(false)}
                type="button"
              >
                Save a backup folder…
              </button>
              <button
                className={styles.ghost}
                data-testid="backup-restore-file"
                disabled={busy || restoreBusy || needsReload}
                onClick={() => void restoreFromFile()}
                type="button"
              >
                Restore from file…
              </button>
              <button
                className={styles.ghost}
                data-testid="backup-restore-folder"
                disabled={busy || restoreBusy || needsReload}
                onClick={() => void restoreFromFolder()}
                type="button"
              >
                Restore from folder…
              </button>
            </div>
          ) : null}

          {overwriteCopy ? (
            <div className={styles.warning} role="alert">
              <p>
                <strong>{baseName(overwriteCopy)}</strong> is not empty. Replace its
                contents with a new backup folder? This cannot be undone.
              </p>
              <div className={styles.actions}>
                <button
                  className={styles.danger}
                  data-testid="backup-confirm-overwrite"
                  disabled={busy}
                  onClick={() => void saveCopy(true, overwriteCopy)}
                  type="button"
                >
                  Replace folder
                </button>
                <button
                  className={styles.ghost}
                  disabled={busy}
                  onClick={() => setOverwriteCopy(null)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          {libraryPath ? (
            <p className={styles.hint}>Library: {libraryPath}</p>
          ) : null}
          {directory ? (
            <p className={styles.hint}>
              Backups: {directory}
              {diskUsage > 0 ? ` · ${formatSize(diskUsage)} in backups` : ""}
            </p>
          ) : null}

          {backups.length === 0 ? (
            <p className={styles.hint}>No backups yet.</p>
          ) : (
            <div className={styles.backupList} data-testid="backup-list">
              {backups.map((entry) => (
                <div className={styles.backupRow} key={entry.path}>
                  <div className={styles.backupMeta}>
                    <span className={styles.backupName}>{entry.name}</span>
                    {entry.tiers?.length ? (
                      <span className={styles.tierBadges}>
                        {entry.tiers.map((tier) => (
                          <span className={styles.tierBadge} key={tier}>
                            {tierLabel(tier)}
                          </span>
                        ))}
                      </span>
                    ) : null}
                    <span>
                      {reasonLabel(entry.reason)} · {formatTime(entry.created_at)} ·{" "}
                      {formatSize(entry.size_bytes)} · schema {entry.schema_version ?? "?"}
                      {` · ${mediaLabel(
                        entry.media_format ?? "none",
                        entry.media_blob_count ?? null,
                      )}`}
                      {typeof entry.media_blob_bytes === "number"
                        ? ` (${formatSize(entry.media_blob_bytes)})`
                        : ""}
                    </span>
                  </div>
                  {platform.canRestoreBackups && !needsReload ? (
                    <button
                      className={styles.ghost}
                      disabled={busy || restoreBusy}
                      onClick={() =>
                        void confirmRestorePath(entry.name, entry.path)
                      }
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
                Restore {restoreTarget.isFolder ? "backup folder" : "backup"}{" "}
                <strong>{restoreTarget.name}</strong>? The current library will be
                replaced and the app will restart. A pre-restore backup is created first.
              </p>
              {restoreTarget.schemaVersion !== null ? (
                <p>Backup schema {restoreTarget.schemaVersion}.</p>
              ) : null}
              <p>
                {restoreTarget.mediaFormat === "none"
                  ? "This backup has no image backup. Images from the current library may not be restored."
                  : restoreTarget.mediaFormat === "legacy"
                    ? "This is an older backup with images stored inside its media database; they will be upgraded on the next start."
                    : `This backup contains ${restoreTarget.mediaBlobCount ?? "its"} image files.`}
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
