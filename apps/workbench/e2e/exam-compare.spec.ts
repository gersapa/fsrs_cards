import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("compares the four scheduling policies read-only", async ({ page }) => {
  await page.goto("/");
  await openActivityPanel(page, "Exam planner", "Exam planner");

  const panel = page.getByTestId("exam-planner-panel");
  await expect(panel).toBeVisible();

  const section = page.getByTestId("policy-comparison-section");
  await expect(section).toBeVisible();
  await expect(section).toContainText("Simulated and advisory");

  await section
    .getByRole("button", { name: "Compare policies" })
    .click();

  const result = page.getByTestId("policy-comparison-result");
  await expect(result).toBeVisible({ timeout: 60_000 });
  await expect(result).toContainText("Regular FSRS");
  await expect(result).toContainText("Fully optimized");
  await expect(result).toContainText("E_D − E_B");
  await expect(result).toContainText("Weighted recall");
  await expect(result).toContainText("Attempts (used / allowed)");
  await expect(section).toContainText("never writes cards");
});
