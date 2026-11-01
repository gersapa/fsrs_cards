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
