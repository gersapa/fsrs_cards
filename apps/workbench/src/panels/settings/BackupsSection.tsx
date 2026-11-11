import {
  FsrsCardsApiError,
  type BackupOut,
  type BackupSettingsOut,
  type ExternalReminderOut,
  type ExternalReminderSettingsOut,
} from "@fsrs-cards/api-client";
import { useCallback, useEffect, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import { HelpButton } from "../../shell/HelpButton";
import {
  formatReminderDate,
  intervalForPreset,
  nextReminderLabel,
  presetFor,
  REMINDER_RANGES,
  validateReminder,
  type ReminderPreset,
  type ReminderUnit,
} from "../../shell/externalBackupReminder";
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

interface ReminderDraft {
  enabled: boolean;
  preset: ReminderPreset;
  amount: string;
  unit: ReminderUnit;
  directory: string;
}

const DEFAULT_REMINDER_DRAFT: ReminderDraft = {
  enabled: true,
  preset: "weekly",
  amount: "1",
  unit: "weeks",
  directory: "",
};

function reminderDraftFrom(
  settings: ExternalReminderSettingsOut,
): ReminderDraft {
  return {
    enabled: settings.enabled,
    preset: presetFor(settings.amount, settings.unit),
    amount: String(settings.amount),
    unit: settings.unit,
    directory: settings.default_directory ?? "",
  };
}

function reminderDraftChanged(
  draft: ReminderDraft,
  settings: ExternalReminderSettingsOut,
): boolean {
  const current = reminderDraftFrom(settings);
  return (
    draft.enabled !== current.enabled ||
    draft.amount !== current.amount ||
    draft.unit !== current.unit ||
    draft.directory.trim() !== current.directory
  );
}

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
  const { client, platform, events } = useServices();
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
  const [reminder, setReminder] = useState<ExternalReminderOut | null>(null);
  const [reminderDraft, setReminderDraft] = useState<ReminderDraft>(
    DEFAULT_REMINDER_DRAFT,
  );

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

  const loadReminder = useCallback(async () => {
    try {
      const result = await client.getExternalReminder();
      setReminder(result);
      if (result.settings) {
        setReminderDraft(reminderDraftFrom(result.settings));
      }
    } catch {
      // A reminder failure must not hide the snapshot list.
    }
  }, [client]);

  const refreshAll = useCallback(async () => {
    await Promise.all([load(), loadReminder()]);
  }, [load, loadReminder]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    return events.on("backup.reminderChanged", () => {
      void loadReminder();
    });
  }, [events, loadReminder]);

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

  const reminderAmount = Number(reminderDraft.amount);
  const reminderSettings = reminder?.settings ?? null;
  const reminderStatus = reminder?.status ?? null;
  const reminderValid = validateReminder(
    reminderAmount,
    reminderDraft.unit,
  );
  const reminderChanged = reminderSettings
    ? reminderDraftChanged(reminderDraft, reminderSettings)
    : false;
  const [reminderMin, reminderMax] =
    REMINDER_RANGES[reminderDraft.unit];

  function chooseReminderPreset(preset: ReminderPreset) {
    const interval = intervalForPreset(preset);
    setReminderDraft({
      ...reminderDraft,
      preset,
      ...(interval
        ? { amount: String(interval.amount), unit: interval.unit }
        : {}),
    });
  }

  async function chooseReminderFolder() {
    setError(null);
    setMessage(null);
    try {
      const folder = await platform.chooseBackupFolder();
      if (folder) {
        setReminderDraft({ ...reminderDraft, directory: folder });
      }
    } catch (caught) {
      setError(messageFor(caught, "Could not choose a folder."));
    }
  }

  async function saveReminder() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await client.updateExternalReminder({
        enabled: reminderDraft.enabled,
        amount: reminderAmount,
        unit: reminderDraft.unit,
        default_directory: reminderDraft.directory.trim() || null,
      });
      setReminder(updated);
      if (updated.settings) {
        setReminderDraft(reminderDraftFrom(updated.settings));
      }
      setMessage("Backup reminder saved.");
      events.emit("backup.reminderChanged", {});
    } catch (caught) {
      setError(messageFor(caught, "Could not save the backup reminder."));
    } finally {
      setBusy(false);
    }
  }

  async function backupToDefault() {
    if (
      !reminderSettings?.default_directory ||
      !reminderSettings.default_directory_available
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await client.exportBackup({
        destination: reminderSettings.default_directory,
        overwrite: false,
        mode: "dated",
      });
      setMessage(`External backup saved: ${result.path}`);
      await refreshAll();
      events.emit("backup.reminderChanged", {});
    } catch (caught) {
      setError(messageFor(caught, "Could not save the external backup."));
    } finally {
      setBusy(false);
    }
  }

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
        mode: "exact",
      });
      setOverwriteCopy(null);
      setMessage(`Backup copy saved: ${result.path}`);
      await refreshAll();
      events.emit("backup.reminderChanged", {});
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
              {busy ? "Snapshotting…" : "Snapshot now"}
            </button>
            <button
              className={styles.ghost}
              data-testid="backup-refresh"
              disabled={busy || restoreBusy}
              onClick={() => void refreshAll()}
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

          {reminder?.supported && reminderSettings && reminderStatus ? (
            <div
              className={styles.block}
              data-testid="external-backup-reminder"
              data-settings-section="external-backup-reminder"
            >
              <h3>
                External backup reminder{" "}
                <HelpButton
                  topic="backups"
                  hint="Cadence, external location, and which copies reset the reminder."
                  subject="external backup reminders"
                />
              </h3>
              <p className={styles.hint}>
                The app never copies the library externally by itself. Only a
                successful external copy resets this reminder; snapshots and
                restores inside the profile do not.
              </p>
              <label className={styles.checkbox}>
                <input
                  checked={reminderDraft.enabled}
                  data-testid="reminder-enabled"
                  onChange={(event) =>
                    setReminderDraft({
                      ...reminderDraft,
                      enabled: event.target.checked,
                    })
                  }
                  type="checkbox"
                />
                Remind me to make an external backup
              </label>
              <div className={styles.labels}>
                <label className={styles.threshold}>
                  Cadence
                  <select
                    data-testid="reminder-preset"
                    onChange={(event) =>
                      chooseReminderPreset(
                        event.target.value as ReminderPreset,
                      )
                    }
                    value={reminderDraft.preset}
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="custom">Custom</option>
                  </select>
                </label>
                {reminderDraft.preset === "custom" ? (
                  <>
                    <label className={styles.threshold}>
                      Every
                      <input
                        data-testid="reminder-amount"
                        max={reminderMax}
                        min={reminderMin}
                        onChange={(event) =>
                          setReminderDraft({
                            ...reminderDraft,
                            amount: event.target.value,
                          })
                        }
                        step={1}
                        type="number"
                        value={reminderDraft.amount}
                      />
                    </label>
                    <label className={styles.threshold}>
                      Unit
                      <select
                        data-testid="reminder-unit"
                        onChange={(event) =>
                          setReminderDraft({
                            ...reminderDraft,
                            unit: event.target.value as ReminderUnit,
                          })
                        }
                        value={reminderDraft.unit}
                      >
                        <option value="days">days</option>
                        <option value="weeks">weeks</option>
                        <option value="months">months</option>
                      </select>
                    </label>
                  </>
                ) : null}
              </div>
              <label className={styles.threshold}>
                Default external location
                <input
                  data-testid="reminder-directory"
                  onChange={(event) =>
                    setReminderDraft({
                      ...reminderDraft,
                      directory: event.target.value,
                    })
                  }
                  placeholder="No default location"
                  type="text"
                  value={reminderDraft.directory}
                />
              </label>
              <div className={styles.actions}>
                {platform.canManageBackupFiles ? (
                  <button
                    className={styles.ghost}
                    data-testid="reminder-choose-folder"
                    disabled={busy}
                    onClick={() => void chooseReminderFolder()}
                    type="button"
                  >
                    Choose folder…
                  </button>
                ) : null}
                <button
                  className={styles.ghost}
                  data-testid="reminder-clear-folder"
                  disabled={busy || !reminderDraft.directory}
                  onClick={() =>
                    setReminderDraft({ ...reminderDraft, directory: "" })
                  }
                  type="button"
                >
                  Clear
                </button>
              </div>
              <p className={styles.hint}>
                Each backup is saved in a new dated folder inside this location.
              </p>
              <p className={styles.hint} data-testid="reminder-status">
                Last external backup:{" "}
                {formatReminderDate(reminderStatus.last_external_export_at)}
                {" · "}
                {nextReminderLabel(reminderSettings, reminderStatus)}
              </p>
              {!reminderSettings.default_directory_available ? (
                <p className={styles.warning} role="alert">
                  The default external location is unavailable. The reminder
                  still works; choose another folder before backing up.
                </p>
              ) : null}
              <div className={styles.actions}>
                <button
                  className={styles.primary}
                  data-testid="reminder-save"
                  disabled={busy || !reminderValid || !reminderChanged}
                  onClick={() => void saveReminder()}
                  type="button"
                >
                  Save reminder
                </button>
                {reminderSettings.default_directory &&
                reminderSettings.default_directory_available ? (
                  <button
                    className={styles.ghost}
                    data-testid="reminder-backup-default"
                    disabled={busy}
                    onClick={() => void backupToDefault()}
                    type="button"
                  >
                    Back up to default location
                  </button>
                ) : null}
              </div>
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
