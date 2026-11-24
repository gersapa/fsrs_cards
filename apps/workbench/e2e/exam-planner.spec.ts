import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test("creates and replans an advisory exam plan", async ({ page }) => {
  const createBodies: unknown[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith("/v1/exam-plans")
    ) {
      createBodies.push(JSON.parse(request.postData() ?? "null"));
    }
  });

  await page.goto("/");
  await openActivityPanel(page, "Exam planner", "Exam planner");

  const panel = page.getByTestId("exam-planner-panel");
  await expect(panel).toBeVisible();

  // The pane states the no-new-cards rule and exposes the scenario controls.
  await expect(panel.getByTestId("exam-new-card-note")).toContainText(
    "does not introduce new cards",
  );
  await expect(panel.getByLabel("Total attempt cap")).toBeVisible();
  await expect(panel.getByLabel("Allowed study dates")).toBeVisible();
  await expect(panel.getByLabel("Blackout dates")).toBeVisible();
  await expect(panel.getByLabel("Preset IDs")).toBeVisible();
  await expect(panel.getByLabel("Tags")).toBeVisible();
  await expect(panel.getByLabel("Card IDs", { exact: true })).toBeVisible();
  await expect(panel.getByLabel("Exclude card IDs")).toBeVisible();

  await panel.getByLabel("Total attempt cap").fill("900");
  await panel.getByLabel("Blackout dates").fill("2020-01-01");

  await panel.getByRole("button", { name: "Create plan" }).click();
  const result = page.getByTestId("exam-plan-result");
  await expect(result).toBeVisible({ timeout: 30_000 });
  await expect(result).toContainText("feasible");

  expect(createBodies).toHaveLength(1);
  expect(createBodies[0]).toMatchObject({
    total_attempt_cap: 900,
    blackout_dates: ["2020-01-01"],
    allowed_study_dates: null,
    scope: { include_new_cards: false },
  });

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
