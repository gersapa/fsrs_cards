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
  const personalized = panel.getByTestId("personalized-model-toggle");
  await expect(personalized).not.toBeChecked();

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
    personalized_model: false,
    scope: { include_new_cards: false },
  });
  await expect(page.getByTestId("grade-model-notice").first()).toContainText(
    "Generic preset active.",
  );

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

function localDate(offsetDays: number): string {
  const value = new Date();
  value.setDate(value.getDate() + offsetDays);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

test("creates a plan with per-date attempt caps", async ({ page }) => {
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

  const first = localDate(1);
  const second = localDate(2);
  await panel.getByLabel("Allowed study dates").fill(`${first}, ${second}`);
  await panel
    .getByLabel("Per-date attempt caps")
    .fill(`${first}=500\n${second}=500`);

  await panel.getByRole("button", { name: "Create plan" }).click();
  await expect(page.getByTestId("exam-plan-result")).toBeVisible({
    timeout: 30_000,
  });

  expect(createBodies).toHaveLength(1);
  expect(createBodies[0]).toMatchObject({
    allowed_study_dates: [first, second],
    daily_attempt_cap: null,
    daily_attempt_caps: { [first]: 500, [second]: 500 },
  });
});

test("rejects a malformed per-date cap before posting", async ({ page }) => {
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

  await panel.getByLabel("Per-date attempt caps").fill("2026-02-30=10");
  await panel.getByRole("button", { name: "Create plan" }).click();

  await expect(panel.getByRole("alert")).toContainText("Per-date caps:");
  expect(createBodies).toHaveLength(0);
});
