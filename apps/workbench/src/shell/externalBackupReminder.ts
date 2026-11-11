import type {
  ExternalReminderOut,
  ExternalReminderSettingsOut,
  ExternalReminderStatusOut,
  UpdateExternalReminder,
} from "@fsrs-cards/api-client";

export type ReminderUnit = "days" | "weeks" | "months";
export type ReminderPreset = "daily" | "weekly" | "monthly" | "custom";

export const REMINDER_RANGES: Record<ReminderUnit, readonly [number, number]> = {
  days: [1, 30],
  weeks: [1, 4],
  months: [1, 12],
};

export const EXTERNAL_REMINDER_NOTIFIED_KEY =
  "fsrs-cards.backup.external-reminder.notified.v1";

export const EXTERNAL_REMINDER_NOTIFICATION =
  "It's time to make an external backup of your FSRS Cards library.";

export interface ReminderClient {
  getExternalReminder(): Promise<ExternalReminderOut>;
  updateExternalReminder(
    body: UpdateExternalReminder,
  ): Promise<ExternalReminderOut>;
  snoozeExternalReminder(): Promise<ExternalReminderOut>;
}

export function presetFor(
  amount: number,
  unit: ReminderUnit,
): ReminderPreset {
  if (amount !== 1) {
    return "custom";
  }
  if (unit === "days") {
    return "daily";
  }
  if (unit === "weeks") {
    return "weekly";
  }
  return "monthly";
}

export function intervalForPreset(
  preset: ReminderPreset,
): { amount: number; unit: ReminderUnit } | null {
  switch (preset) {
    case "daily":
      return { amount: 1, unit: "days" };
    case "weekly":
      return { amount: 1, unit: "weeks" };
    case "monthly":
      return { amount: 1, unit: "months" };
    default:
      return null;
  }
}

export function validateReminder(amount: number, unit: ReminderUnit): boolean {
  const [low, high] = REMINDER_RANGES[unit];
  return Number.isInteger(amount) && amount >= low && amount <= high;
}

export function formatReminderDate(value: string | null): string {
  if (!value) {
    return "Never";
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function nextReminderLabel(
  settings: ExternalReminderSettingsOut,
  status: ExternalReminderStatusOut,
): string {
  if (!settings.enabled) {
    return "Off";
  }
  if (status.is_due) {
    return "Due now";
  }
  if (
    status.snoozed_until &&
    status.next_due_at === status.snoozed_until
  ) {
    return `Snoozed until ${formatReminderDate(status.snoozed_until)}`;
  }
  return `Next reminder: ${formatReminderDate(status.next_due_at)}`;
}

export function snoozeButtonLabel(days: number): string {
  return `Later (${days} ${days === 1 ? "day" : "days"})`;
}

export function reminderNotificationKey(
  status: ExternalReminderStatusOut,
): string {
  return status.next_due_at;
}

interface ControllerOptions {
  client: ReminderClient;
  notify?: (message: string) => Promise<void>;
  storage?: Storage | null;
  pollMs?: number;
  onState: (state: ExternalReminderOut | null) => void;
  onError?: (error: unknown) => void;
  onChanged?: (state: ExternalReminderOut) => void;
}

/**
 * Polls the reminder resource, keeps the banner state, and emits one native
 * notification per due occurrence. React-free so it can be unit-tested in the
 * Node Vitest environment.
 */
export class ExternalBackupReminderController {
  private readonly client: ReminderClient;
  private readonly notify?: (message: string) => Promise<void>;
  private readonly storage?: Storage | null;
  private readonly pollMs: number;
  private readonly onState: (state: ExternalReminderOut | null) => void;
  private readonly onError?: (error: unknown) => void;
  private readonly onChanged?: (state: ExternalReminderOut) => void;
  private timer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;
  private disposed = false;
  private lastNotifiedKey: string | null = null;

  constructor(options: ControllerOptions) {
    this.client = options.client;
    this.notify = options.notify;
    this.storage = options.storage;
    this.pollMs = options.pollMs ?? 60_000;
    this.onState = options.onState;
    this.onError = options.onError;
    this.onChanged = options.onChanged;
  }

  start(): void {
    if (this.timer !== null || this.disposed) {
      return;
    }
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), this.pollMs);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
  }

  async refresh(): Promise<void> {
    if (this.refreshing || this.disposed) {
      return;
    }
    this.refreshing = true;
    try {
      const state = await this.client.getExternalReminder();
      if (this.disposed) {
        return;
      }
      this.onState(state);
      await this.maybeNotify(state);
    } catch (error) {
      if (!this.disposed) {
        this.onError?.(error);
      }
    } finally {
      this.refreshing = false;
    }
  }

  async snooze(): Promise<ExternalReminderOut> {
    const state = await this.client.snoozeExternalReminder();
    if (!this.disposed) {
      this.onState(state);
      this.onChanged?.(state);
    }
    return state;
  }

  async turnOff(): Promise<ExternalReminderOut> {
    const state = await this.client.updateExternalReminder({ enabled: false });
    if (!this.disposed) {
      this.onState(state);
      this.onChanged?.(state);
    }
    return state;
  }

  private async maybeNotify(state: ExternalReminderOut): Promise<void> {
    if (
      this.notify === undefined ||
      !state.supported ||
      !state.settings?.enabled ||
      !state.status ||
      !state.status.is_due
    ) {
      return;
    }
    const key = reminderNotificationKey(state.status);
    const stored = this.storage?.getItem(EXTERNAL_REMINDER_NOTIFIED_KEY);
    if (stored === key || this.lastNotifiedKey === key) {
      return;
    }
    try {
      await this.notify(EXTERNAL_REMINDER_NOTIFICATION);
    } catch {
      // Permission denial is not an error the banner needs to surface.
    } finally {
      this.lastNotifiedKey = key;
      try {
        this.storage?.setItem(EXTERNAL_REMINDER_NOTIFIED_KEY, key);
      } catch {
        // Storage may be unavailable in private windows; the in-app banner remains.
      }
    }
  }
}
