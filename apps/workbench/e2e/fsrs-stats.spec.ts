import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("FSRS Stats opens from the Statistics activity and explains its setting", async ({
  page,
}) => {
  await page.goto("/");
  await openActivityPanel(page, "Statistics", "Statistics");
  await page.getByTestId("statistics-open-fsrs-stats").click();

  const panel = page.getByTestId("fsrs-stats-panel");
  await expect(panel).toBeVisible();
  await expect(
    panel.getByRole("heading", { name: "FSRS Stats" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Help for FSRS Stats" }),
  ).toBeVisible();
  await expect(panel.getByText("Steps stats is turned off")).toBeVisible();
});
