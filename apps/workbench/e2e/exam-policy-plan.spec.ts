import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("activates a compared strategy as the exam plan", async ({ page }) => {
  const policyBodies: unknown[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith("/v1/exam-plans/from-policy")
    ) {
      policyBodies.push(JSON.parse(request.postData() ?? "null"));
    }
  });

  await page.goto("/");
  await openActivityPanel(page, "Exam planner", "Exam planner");
  const panel = page.getByTestId("exam-planner-panel");
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: "Compare policies" }).click();
  await expect(page.getByTestId("policy-comparison-result")).toBeVisible({
    timeout: 60_000,
  });
  await expect(panel.getByTestId("policy-plan-select")).toBeVisible();
  await panel
    .getByTestId("policy-plan-select")
    .selectOption("FULLY_OPTIMIZED");
  await panel.getByTestId("use-policy-as-plan").click();

  await expect(page.getByTestId("exam-plan-result")).toBeVisible({
    timeout: 60_000,
  });
  await expect(
    panel.getByText("Activated the chosen strategy as the active plan."),
  ).toBeVisible();

  expect(policyBodies).toHaveLength(1);
  expect(policyBodies[0]).toMatchObject({ policy: "FULLY_OPTIMIZED" });
  expect(policyBodies[0]).not.toHaveProperty("policies");
});
