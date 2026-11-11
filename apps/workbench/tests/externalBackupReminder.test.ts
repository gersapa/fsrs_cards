import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  ExternalReminderOut,
  ExternalReminderSettingsOut,
  ExternalReminderStatusOut,
} from "@fsrs-cards/api-client";

import {
  EXTERNAL_REMINDER_NOTIFICATION,
  ExternalBackupReminderController,
  formatReminderDate,
  intervalForPreset,
  nextReminderLabel,
  presetFor,
  snoozeButtonLabel,
  validateReminder,
  type ReminderClient,
} from "../src/shell/externalBackupReminder";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

const SETTINGS: ExternalReminderSettingsOut = {
  enabled: true,
  amount: 1,
  unit: "weeks",
  default_directory: null,
  default_directory_available: true,
};

const STATUS: ExternalReminderStatusOut = {
  started_at: "2026-11-01T10:00:00Z",
  last_external_export_at: null,
  snoozed_until: null,
  next_due_at: "2026-11-08T10:00:00Z",
  is_due: true,
  snooze_days: 1,
};

function state(
  overrides: Partial<ExternalReminderOut> = {},
  status: Partial<ExternalReminderStatusOut> = {},
  settings: Partial<ExternalReminderSettingsOut> = {},
): ExternalReminderOut {
  return {
    supported: true,
    settings: { ...SETTINGS, ...settings },
    status: { ...STATUS, ...status },
    ...overrides,
  };
}

function clientFor(value: ExternalReminderOut): ReminderClient {
  return {
    getExternalReminder: vi.fn(async () => value),
    updateExternalReminder: vi.fn(async () => ({
      ...value,
      settings: value.settings
        ? { ...value.settings, enabled: false }
        : null,
    })),
    snoozeExternalReminder: vi.fn(async () => ({
      ...value,
      status: value.status
        ? {
            ...value.status,
            is_due: false,
            snoozed_until: "2026-11-09T10:00:00Z",
            next_due_at: "2026-11-09T10:00:00Z",
          }
        : null,
    })),
  };
}

describe("reminder helpers", () => {
  it("maps presets and custom intervals", () => {
    expect(presetFor(1, "days")).toBe("daily");
    expect(presetFor(1, "weeks")).toBe("weekly");
    expect(presetFor(1, "months")).toBe("monthly");
    expect(presetFor(2, "weeks")).toBe("custom");
    expect(intervalForPreset("weekly")).toEqual({
      amount: 1,
      unit: "weeks",
    });
    expect(intervalForPreset("custom")).toBeNull();
  });

  it("validates the conventional ranges", () => {
    expect(validateReminder(1, "days")).toBe(true);
    expect(validateReminder(30, "days")).toBe(true);
    expect(validateReminder(31, "days")).toBe(false);
    expect(validateReminder(0, "weeks")).toBe(false);
    expect(validateReminder(4, "weeks")).toBe(true);
    expect(validateReminder(5, "weeks")).toBe(false);
    expect(validateReminder(12, "months")).toBe(true);
    expect(validateReminder(13, "months")).toBe(false);
    expect(validateReminder(1.5, "days")).toBe(false);
  });

  it("formats dates and labels", () => {
    expect(formatReminderDate(null)).toBe("Never");
    expect(formatReminderDate("not a date")).toBe("not a date");
    expect(
      nextReminderLabel(
        { ...SETTINGS, enabled: false },
        { ...STATUS, is_due: false },
      ),
    ).toBe("Off");
    expect(nextReminderLabel(SETTINGS, STATUS)).toBe("Due now");
    expect(
      nextReminderLabel(SETTINGS, {
        ...STATUS,
        is_due: false,
        snoozed_until: "2026-11-09T10:00:00Z",
        next_due_at: "2026-11-09T10:00:00Z",
      }),
    ).toContain("Snoozed until");
    expect(snoozeButtonLabel(1)).toBe("Later (1 day)");
    expect(snoozeButtonLabel(2)).toBe("Later (2 days)");
  });
});

describe("ExternalBackupReminderController", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("notifies once per due occurrence", async () => {
    const client = clientFor(state());
    const notify = vi.fn(async () => undefined);
    const storage = memoryStorage();
    const controller = new ExternalBackupReminderController({
      client,
      notify,
      storage,
      onState: vi.fn(),
    });

    await controller.refresh();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(EXTERNAL_REMINDER_NOTIFICATION);

    await controller.refresh();
    expect(notify).toHaveBeenCalledTimes(1);

    vi.mocked(client.getExternalReminder).mockResolvedValue(
      state({}, { next_due_at: "2026-11-10T10:00:00Z" }),
    );
    await controller.refresh();
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("does not notify when disabled, unsupported, or not due", async () => {
    const notify = vi.fn(async () => undefined);
    for (const value of [
      state({}, {}, { enabled: false }),
      state({ supported: false, settings: null, status: null }),
      state({}, { is_due: false }),
    ]) {
      const controller = new ExternalBackupReminderController({
        client: clientFor(value),
        notify,
        storage: memoryStorage(),
        onState: vi.fn(),
      });
      await controller.refresh();
    }
    expect(notify).not.toHaveBeenCalled();
  });

  it("deduplicates in memory when storage is unavailable", async () => {
    const client = clientFor(state());
    const notify = vi.fn(async () => undefined);
    const controller = new ExternalBackupReminderController({
      client,
      notify,
      storage: null,
      onState: vi.fn(),
    });

    await controller.refresh();
    await controller.refresh();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("starts, polls, and stops", async () => {
    vi.useFakeTimers();
    const client = clientFor(state({}, { is_due: false }));
    const controller = new ExternalBackupReminderController({
      client,
      pollMs: 60_000,
      onState: vi.fn(),
    });

    controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(client.getExternalReminder).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(client.getExternalReminder).toHaveBeenCalledTimes(2);

    controller.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(client.getExternalReminder).toHaveBeenCalledTimes(2);
  });

  it("snoozes and turns off through the client", async () => {
    const client = clientFor(state());
    const onChanged = vi.fn();
    const onState = vi.fn();
    const controller = new ExternalBackupReminderController({
      client,
      storage: memoryStorage(),
      onState,
      onChanged,
    });

    const snoozed = await controller.snooze();
    expect(client.snoozeExternalReminder).toHaveBeenCalledTimes(1);
    expect(snoozed.status?.snoozed_until).toBe("2026-11-09T10:00:00Z");
    expect(onChanged).toHaveBeenCalledWith(snoozed);

    const off = await controller.turnOff();
    expect(client.updateExternalReminder).toHaveBeenCalledWith({
      enabled: false,
    });
    expect(off.settings?.enabled).toBe(false);
    expect(onChanged).toHaveBeenCalledWith(off);
    expect(onState).toHaveBeenCalled();
  });

  it("stops updating after dispose", async () => {
    const client = clientFor(state());
    const onState = vi.fn();
    const controller = new ExternalBackupReminderController({
      client,
      onState,
    });
    controller.dispose();
    await controller.refresh();
    expect(client.getExternalReminder).not.toHaveBeenCalled();
    expect(onState).not.toHaveBeenCalled();
  });
});
