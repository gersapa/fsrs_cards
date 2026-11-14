import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "./fixtures/test";

async function openSettings(page: Page): Promise<void> {
  await page.goto("/");
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Settings" })
    .click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await expect(page.getByTestId("settings-backups")).toBeVisible();
}

async function resetReminder(request: APIRequestContext): Promise<void> {
  // Disabling clears a pending snooze; re-enabling restores the default cadence.
  await request.patch("/v1/maintenance/backups/reminder", {
    data: { enabled: false },
  });
  await request.patch("/v1/maintenance/backups/reminder", {
    data: {
      enabled: true,
      amount: 1,
      unit: "weeks",
      default_directory: null,
    },
  });
}

function dueReminder(defaultDirectory: string | null = null) {
  return {
    supported: true,
    settings: {
      enabled: true,
      amount: 1,
      unit: "weeks",
      default_directory: defaultDirectory,
      default_directory_available: true,
    },
    status: {
      started_at: "2026-01-01T00:00:00Z",
      last_external_export_at: null,
      snoozed_until: null,
      next_due_at: "2020-01-01T00:00:00Z",
      is_due: true,
      snooze_days: 1,
    },
  };
}

test("settings can create a backup and list it", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("contextual-sidebar").getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await expect(page.getByTestId("settings-backups")).toBeVisible();

  await page.getByTestId("backup-now").click();
  await expect(page.getByText(/Backup created: library-.*\.sqlite/)).toBeVisible();
  const list = page.getByTestId("backup-list");
  await expect(list).toBeVisible();
  await expect(list.getByText("Manual").first()).toBeVisible();
  await expect(list.getByRole("button", { name: "Restore" })).toHaveCount(0);
});

test("settings keep the tier counts and hide desktop-only file actions", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("contextual-sidebar").getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("settings-backups")).toBeVisible();

  await page.getByTestId("backup-interval").fill("45");
  await page.getByTestId("backup-recent").fill("12");
  await page.getByTestId("backup-daily").fill("10");
  await page.getByTestId("backup-weekly").fill("5");
  await page.getByTestId("backup-monthly").fill("8");
  await page.getByTestId("backup-save-settings").click();
  await expect(page.getByText("Backup settings saved.")).toBeVisible();

  await expect(page.getByTestId("backup-save-copy")).toHaveCount(0);
  await expect(page.getByTestId("backup-restore-file")).toHaveCount(0);
  await expect(page.getByTestId("backup-restore-folder")).toHaveCount(0);
  await expect(page.getByTestId("backup-choose-folder")).toHaveCount(0);
  await expect(page.getByTestId("backup-use-default")).toHaveCount(0);

  await page.reload();
  await page.getByTestId("contextual-sidebar").getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("backup-interval")).toHaveValue("45");
  await expect(page.getByTestId("backup-recent")).toHaveValue("12");
  await expect(page.getByTestId("backup-daily")).toHaveValue("10");
  await expect(page.getByTestId("backup-weekly")).toHaveValue("5");
  await expect(page.getByTestId("backup-monthly")).toHaveValue("8");
});

test.afterEach(async ({ request }) => {
  try {
    await resetReminder(request);
  } catch {
    // A failed assertion may leave the page or backend unavailable; cleanup is best-effort.
  }
});

test("external backup reminder settings persist", async ({ page }) => {
  await openSettings(page);
  const block = page.getByTestId("external-backup-reminder");
  await expect(block).toBeVisible();
  await expect(page.getByTestId("reminder-enabled")).toBeChecked();
  await expect(page.getByTestId("reminder-preset")).toHaveValue("weekly");
  await expect(page.getByTestId("reminder-status")).toContainText("Never");

  await page.getByTestId("reminder-preset").selectOption("custom");
  await page.getByTestId("reminder-amount").fill("10");
  await page.getByTestId("reminder-unit").selectOption("days");
  const parent = mkdtempSync(join(tmpdir(), "fsrs-e2e-external-"));
  await page.getByTestId("reminder-directory").fill(parent);
  await page.getByTestId("reminder-save").click();
  await expect(page.getByText("Backup reminder saved.")).toBeVisible();

  await openSettings(page);
  await expect(page.getByTestId("reminder-preset")).toHaveValue("custom");
  await expect(page.getByTestId("reminder-amount")).toHaveValue("10");
  await expect(page.getByTestId("reminder-unit")).toHaveValue("days");
  await expect(page.getByTestId("reminder-directory")).toHaveValue(parent);
});

test("a due banner can be snoozed", async ({ page }) => {
  let serveDue = true;
  await page.route("**/v1/maintenance/backups/reminder", async (route) => {
    if (route.request().method() === "GET" && serveDue) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(dueReminder()),
      });
    } else {
      await route.continue();
    }
  });
  await page.goto("/");
  const banner = page.getByTestId("external-backup-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Time for an external backup");
  serveDue = false;

  await page.getByTestId("external-backup-banner-later").click();
  await expect(banner).toBeHidden();
});

test("a due banner can turn reminders off", async ({ page, request }) => {
  let serveDue = true;
  await page.route("**/v1/maintenance/backups/reminder", async (route) => {
    if (route.request().method() === "GET" && serveDue) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(dueReminder()),
      });
    } else {
      await route.continue();
    }
  });
  await page.goto("/");
  const banner = page.getByTestId("external-backup-banner");
  await expect(banner).toBeVisible();
  serveDue = false;

  await page.getByTestId("external-backup-banner-off").click();
  await expect(banner).toBeHidden();
  const status = await request.get("/v1/maintenance/backups/reminder");
  expect((await status.json()).settings.enabled).toBe(false);
});

test("Back up now opens Data and backups when no default location is set", async ({
  page,
}) => {
  let serveDue = true;
  await page.route("**/v1/maintenance/backups/reminder", async (route) => {
    if (route.request().method() === "GET" && serveDue) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(dueReminder()),
      });
    } else {
      await route.continue();
    }
  });
  await page.goto("/");
  const banner = page.getByTestId("external-backup-banner");
  await expect(banner).toBeVisible();
  serveDue = false;

  await page.getByTestId("external-backup-banner-now").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await expect(page.getByTestId("settings-backups")).toBeVisible();
  await expect(page.getByTestId("external-backup-reminder")).toBeVisible();
});

test("Back up now writes a dated folder under the default location", async ({
  page,
  request,
}) => {
  const parent = mkdtempSync(join(tmpdir(), "fsrs-e2e-external-"));
  await request.patch("/v1/maintenance/backups/reminder", {
    data: {
      enabled: true,
      amount: 1,
      unit: "weeks",
      default_directory: parent,
    },
  });
  let serveDue = true;
  await page.route("**/v1/maintenance/backups/reminder", async (route) => {
    if (route.request().method() === "GET" && serveDue) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(dueReminder(parent)),
      });
    } else {
      await route.continue();
    }
  });
  const captured: { body: Record<string, unknown> | null } = {
    body: null,
  };
  await page.route("**/v1/maintenance/backups/export", async (route) => {
    if (route.request().method() === "POST") {
      captured.body = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          name: "library-test-manual",
          path: join(parent, "library-test-manual"),
          size_bytes: 1,
          schema_version: 40,
        }),
      });
    } else {
      await route.continue();
    }
  });

  await page.goto("/");
  const banner = page.getByTestId("external-backup-banner");
  await expect(banner).toBeVisible();
  serveDue = false;

  await page.getByTestId("external-backup-banner-now").click();
  await expect.poll(() => captured.body).not.toBeNull();
  expect(captured.body?.destination).toBe(parent);
  expect(captured.body?.mode).toBe("dated");
  await expect(banner).toBeHidden();
});
