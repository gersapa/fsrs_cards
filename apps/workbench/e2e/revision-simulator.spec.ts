import { expect, test } from "./fixtures/test";

import { selectActivity } from "./support/activity";

test("Revision Simulator runs a small synthetic scenario", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await selectActivity(page, "Exam");

  const panel = page.getByTestId("revision-simulator-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Revision simulator" })).toBeVisible();
  // The initial source follows the profile; this test deliberately runs the
  // synthetic collection regardless of whether the library has cards.
  await panel.getByRole("button", { name: "Simulator defaults" }).click();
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

  await expect(
    panel.getByTestId("simulator-progress"),
  ).toContainText("Simulation complete", {
    timeout: 180_000,
  });
  await expect(panel.getByRole("heading", { name: "Exam-day forecast" })).toBeVisible();
  await expect(
    panel.locator("p", { hasText: "Synthetic collection" }).last(),
  ).toBeVisible();
  await expect(panel.getByRole("cell", { name: "Regular FSRS" }).first()).toBeVisible();
});

test("Study before revision starts is one shared control", async ({ page }) => {
  await page.goto("/");
  await selectActivity(page, "Exam");

  const panel = page.getByTestId("revision-simulator-panel");
  await panel.getByText("Planner and new cards", { exact: true }).click();
  const control = panel.getByLabel("Study before revision starts");
  await expect(control).toHaveCount(1);
  await expect(control).toHaveValue("regular_fsrs");

  await control.selectOption("no_study");
  await expect(control).toHaveValue("no_study");

  await panel.getByRole("tab", { name: "Backward Planning" }).click();
  await expect(control).toHaveValue("no_study");
});

test("Numeric fields clear, retype, and restore their default on blur", async ({
  page,
}) => {
  await page.goto("/");
  await selectActivity(page, "Exam");

  const panel = page.getByTestId("revision-simulator-panel");
  const days = panel.getByLabel("Revision days");
  await expect(days).toHaveValue("10");

  await days.fill("");
  await expect(days).toHaveValue("");
  await days.blur();
  await expect(days).toHaveValue("10");

  await days.fill("4");
  await expect(days).toHaveValue("4");
  await days.blur();
  await expect(days).toHaveValue("4");

  const cap = panel.getByLabel("Attempts per day (blank = no cap)");
  await cap.fill("");
  await cap.blur();
  await expect(cap).toHaveValue("");
});

test("Saved defaults survive a reload and clear back to shipped values", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await selectActivity(page, "Exam");

  const panel = page.getByTestId("revision-simulator-panel");
  const save = panel.getByRole("button", { name: "Save as default" });
  await expect(save).toBeEnabled();
  await panel.getByLabel("Revision days").fill("4");
  await save.click();
  await expect(panel.getByRole("status")).toContainText("Saved as default");

  await page.reload();
  await selectActivity(page, "Exam");
  const reloaded = page.getByTestId("revision-simulator-panel");
  await expect(reloaded.getByLabel("Revision days")).toHaveValue("4");

  const clear = reloaded.getByRole("button", {
    name: "Clear saved default",
  });
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(reloaded.getByRole("status")).toContainText(
    "Cleared your saved default",
  );

  await page.reload();
  await selectActivity(page, "Exam");
  await expect(
    page.getByTestId("revision-simulator-panel").getByLabel("Revision days"),
  ).not.toHaveValue("4");
});

test("Follow-up scoring depth follows adaptive strategies and survives tabs", async ({
  page,
}) => {
  await page.goto("/");
  await selectActivity(page, "Exam");

  const panel = page.getByTestId("revision-simulator-panel");
  await panel.getByText("Planner and new cards", { exact: true }).click();

  const depth = panel.getByLabel("Follow-up scoring depth");
  await expect(depth).toBeVisible();

  await panel
    .getByRole("checkbox", { name: "Regular + optimized spare capacity" })
    .uncheck();
  await panel.getByRole("checkbox", { name: "Fully optimized" }).uncheck();
  await expect(
    panel.getByRole("checkbox", { name: "Regular FSRS" }),
  ).toBeChecked();
  await expect(depth).toBeDisabled();

  await panel.getByRole("checkbox", { name: "Fully optimized" }).check();
  await expect(depth).toBeEnabled();

  await depth.selectOption("2");
  await expect(depth).toHaveValue("2");

  await panel.getByRole("tab", { name: "Backward Planning" }).click();
  await expect(depth).toBeVisible();
  await expect(depth).toBeEnabled();
  await expect(depth).toHaveValue("2");

  await panel.getByRole("tab", { name: "Forward Planning" }).click();
  await expect(depth).toHaveValue("2");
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
