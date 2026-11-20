import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("Statistics surfaces help", async ({ page }) => {
  await page.goto("/");
  await openActivityPanel(page, "Statistics", "Statistics");
  const statistics = page.getByTestId("statistics-panel");
  await expect(statistics).toBeVisible();
  await expect(
    statistics.getByRole("button", { name: "Help for Statistics" }),
  ).toBeVisible();
});
