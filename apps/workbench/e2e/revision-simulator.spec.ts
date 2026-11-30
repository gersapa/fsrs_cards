import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("the Revision Simulator runs a synthetic forward simulation", async ({
  page,
}) => {
  await page.goto("/");
  await openActivityPanel(page, "Revision simulator", "Revision simulator");

  const panel = page.getByTestId("revision-simulator-panel");
  await expect(panel.getByRole("heading", { name: "Revision simulator" })).toBeVisible();

  const studied = panel.getByLabel("Studied", { exact: true });
  await expect(studied).toHaveCount(3);
  for (let index = 0; index < 3; index += 1) {
    await studied.nth(index).fill("4");
  }
  await panel.getByLabel("Search rollouts", { exact: true }).fill("1");
  await panel.getByLabel("Validation rollouts", { exact: true }).fill("1");
  await panel.getByLabel(/Workers/).selectOption("8");

  await panel.getByTestId("revision-simulator-run").click();
  const status = panel.getByTestId("revision-simulator-status");
  await expect(status).toContainText(/succeeded|failed/, { timeout: 180_000 });
  const runError = panel.getByTestId("revision-simulator-error");
  if ((await runError.count()) > 0) {
    throw new Error(`simulation failed: ${await runError.innerText()}`);
  }

  await expect(panel.getByText(/sampled simulations/i)).toBeVisible();
  await expect(panel.getByText(/Strategy comparison/)).toBeVisible();
  await expect(panel.getByText(/Exam-day recall/)).toBeVisible();

  await panel.getByRole("tab", { name: "Backward planning" }).click();
  await expect(panel.getByText("Backward search")).toBeVisible();
});
