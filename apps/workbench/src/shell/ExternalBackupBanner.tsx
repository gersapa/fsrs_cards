import type { ExternalReminderOut } from "@fsrs-cards/api-client";
import { useEffect, useRef, useState } from "react";

import { useServices } from "./PanelServicesContext";
import {
  ExternalBackupReminderController,
  formatReminderDate,
  nextReminderLabel,
  snoozeButtonLabel,
} from "./externalBackupReminder";
import { profileStorage } from "./profileStorage";
import { setPendingSettingsTarget } from "./settingsIntent";
import styles from "./Workbench.module.css";

function messageFor(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
}

export function ExternalBackupBanner() {
  const { client, platform, events } = useServices();
  const [state, setState] = useState<ExternalReminderOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<ExternalBackupReminderController | null>(null);

  useEffect(() => {
    const controller = new ExternalBackupReminderController({
      client,
      notify: platform.canManageBackupFiles
        ? (message) => platform.notify(message)
        : undefined,
      storage: profileStorage(),
      onState: setState,
      onChanged: () => events.emit("backup.reminderChanged", {}),
    });
    controllerRef.current = controller;
    controller.start();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        controller.start();
        void controller.refresh();
      } else {
        controller.stop();
      }
    };
    const unsubscribe = events.on("backup.reminderChanged", () => {
      void controller.refresh();
    });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
      controller.dispose();
      controllerRef.current = null;
    };
  }, [client, events, platform]);

  if (
    !state?.supported ||
    !state.settings ||
    !state.status ||
    !state.settings.enabled ||
    !state.status.is_due
  ) {
    return null;
  }

  const settings = state.settings;
  const status = state.status;

  async function backUpNow() {
    setBusy(true);
    setError(null);
    try {
      if (
        settings.default_directory &&
        settings.default_directory_available
      ) {
        const saved = await client.exportBackup({
          destination: settings.default_directory,
          overwrite: false,
          mode: "dated",
        });
        events.emit("status.hint", {
          text: `External backup saved to ${saved.path}`,
        });
        events.emit("backup.reminderChanged", {});
        await controllerRef.current?.refresh();
      } else {
        setPendingSettingsTarget({
          category: "data",
          section: "external-backup-reminder",
        });
        events.emit("pane.openRequested", { type: "settings" });
        events.emit("settings.categoryRequested", {
          category: "data",
          section: "external-backup-reminder",
        });
      }
    } catch (caught) {
      setError(messageFor(caught, "Could not save the external backup."));
    } finally {
      setBusy(false);
    }
  }

  async function later() {
    setBusy(true);
    setError(null);
    try {
      await controllerRef.current?.snooze();
    } catch (caught) {
      setError(messageFor(caught, "Could not snooze the reminder."));
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setError(null);
    try {
      await controllerRef.current?.turnOff();
    } catch (caught) {
      setError(messageFor(caught, "Could not turn off reminders."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={styles.reminderBanner}
      data-testid="external-backup-banner"
      role="status"
      aria-live="polite"
    >
      <div className={styles.reminderCopy}>
        <strong>Time for an external backup</strong>
        <span>
          Last external backup:{" "}
          {formatReminderDate(status.last_external_export_at)} ·{" "}
          {nextReminderLabel(settings, status)}
        </span>
        {!settings.default_directory_available ? (
          <span className={styles.reminderWarning}>
            The default external location is unavailable. Open Settings to choose
            another folder.
          </span>
        ) : null}
        {error ? (
          <span className={styles.reminderWarning} role="alert">
            {error}
          </span>
        ) : null}
      </div>
      <div className={styles.reminderActions}>
        <button
          className={styles.reminderPrimary}
          data-testid="external-backup-banner-now"
          disabled={busy}
          onClick={() => void backUpNow()}
          type="button"
        >
          Back up now
        </button>
        <button
          className={styles.reminderGhost}
          data-testid="external-backup-banner-later"
          disabled={busy}
          onClick={() => void later()}
          type="button"
        >
          {snoozeButtonLabel(status.snooze_days)}
        </button>
        <button
          className={styles.reminderGhost}
          data-testid="external-backup-banner-off"
          disabled={busy}
          onClick={() => void turnOff()}
          type="button"
        >
          Turn off
        </button>
      </div>
    </section>
  );
}
