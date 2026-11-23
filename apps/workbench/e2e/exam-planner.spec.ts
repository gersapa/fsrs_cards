import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("creates and replans an advisory exam plan", async ({ page }) => {
  await page.goto("/");
  await openActivityPanel(page, "Exam planner", "Exam planner");

  const panel = page.getByTestId("exam-planner-panel");
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: "Create plan" }).click();
  const result = page.getByTestId("exam-plan-result");
  await expect(result).toBeVisible({ timeout: 30_000 });
  await expect(result).toContainText("feasible");

  await panel.getByRole("button", { name: "Replan", exact: true }).click();
  await expect(
    panel.getByText("Replanned from the current card state."),
  ).toBeVisible({ timeout: 30_000 });
  await expect(result).toContainText("feasible");

  await panel.getByRole("button", { name: "Rolling replan", exact: true }).click();
  await expect(
    panel.getByText("Rolling replan used the real reviews since this plan was made."),
  ).toBeVisible({ timeout: 30_000 });
  await expect(result).toContainText("feasible");
});
