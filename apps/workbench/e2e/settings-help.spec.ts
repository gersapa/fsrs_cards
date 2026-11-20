import { expect, test } from "./fixtures/test";

test("Settings surfaces help in the header and categories", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  const settings = page.getByTestId("settings-panel");
  await expect(settings).toBeVisible();
  await expect(
    settings.getByRole("button", { name: "Help for Settings" }),
  ).toBeVisible();
  await expect(
    settings.getByRole("button", { name: "Help for Study settings" }),
  ).toBeVisible();
  await expect(
    settings.getByRole("button", { name: "Help for Review & search settings" }),
  ).toBeVisible();
});
