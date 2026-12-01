import { expect, test } from "./fixtures/test";

import { selectActivity } from "./support/activity";

test("Revision Simulator runs a small synthetic scenario", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await selectActivity(page, "Exam");

  const panel = page.getByTestId("revision-simulator-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Revision simulator" })).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Simulator defaults" }),
  ).toHaveAttribute("aria-pressed", "true");

  await panel.getByLabel("Total collection cards (studied + unseen)").fill("24");
  await panel.getByLabel("Revision days").fill("2");
  await panel.getByText("Planner and new cards", { exact: true }).click();
  await panel.getByText("Absences and simulation", { exact: true }).click();
  await panel.getByLabel("Adaptive scoring workers").selectOption("1");
  for (const strategy of ["No revision", "Regular + optimized spare capacity", "Fully optimized"]) {
    await panel.getByRole("checkbox", { name: strategy }).uncheck();
  }
  await panel.getByRole("button", { name: "Run simulation" }).click();

  await expect(panel.getByRole("status").filter({ hasText: "Simulation complete." })).toBeVisible({
    timeout: 180_000,
  });
  await expect(panel.getByRole("heading", { name: "Exam-day forecast" })).toBeVisible();
  await expect(panel.getByText("Synthetic collection", { exact: false }).last()).toBeVisible();
  await expect(panel.getByRole("cell", { name: "Regular FSRS" }).first()).toBeVisible();
});

test("Profile mode explains an empty library and keeps the source switch", async ({
  page,
}) => {
  await page.goto("/");
  await selectActivity(page, "Exam");

  const panel = page.getByTestId("revision-simulator-panel");
  await panel.getByRole("button", { name: "My profile" }).click();

  await expect(
    panel.getByRole("button", { name: "My profile" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    panel.getByText("Simulator defaults will be used.", { exact: false }).first(),
  ).toBeVisible();
  await expect(
    panel.getByText("Tier A · collection assumptions"),
  ).toBeVisible();
});
