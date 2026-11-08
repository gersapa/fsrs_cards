import { expect, test, type Page } from "@playwright/test";

async function openSettings(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
}

test("the theme picker applies a theme and remembers it", async ({ page }) => {
  await openSettings(page);
  const section = page.getByTestId("theme-settings");
  await expect(section).toBeVisible();
  await expect(section.locator("[data-theme]").first()).toBeVisible();

  await page.getByTestId("theme-dracula").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dracula");
  await expect(page.getByTestId("theme-dracula")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dracula");
  await openSettings(page);
  await expect(page.getByTestId("theme-dracula")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Leave the shared profile on the default theme for the rest of the suite.
  await page.getByTestId("theme-dark").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("System follows the operating system appearance", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openSettings(page);
  await page.getByTestId("theme-system").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByTestId("theme-dark").click();
});
