import { expect, test } from "@playwright/test";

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
