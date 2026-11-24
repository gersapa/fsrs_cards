import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

function localDate(offsetDays: number): string {
  const value = new Date();
  value.setDate(value.getDate() + offsetDays);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function localDateTime(offsetDays: number, hour: number): string {
  return `${localDate(offsetDays)}T${String(hour).padStart(2, "0")}:00`;
}

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const value = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + days));
  return value.toISOString().slice(0, 10);
}

function daysBetween(start: string, end: string): number {
  const startValue = new Date(`${start}T00:00:00Z`).getTime();
  const endValue = new Date(`${end}T00:00:00Z`).getTime();
  return Math.round((endValue - startValue) / 86_400_000);
}

function isSunday(isoDate: string): boolean {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay() === 0;
}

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

  // The pane states the no-new-cards rule and exposes the calendar controls.
  await expect(panel.getByTestId("exam-new-card-note")).toContainText(
    "does not introduce new cards",
  );
  await expect(panel.getByLabel("Revision start date")).toBeVisible();
  await expect(panel.getByLabel("Exam date and time")).toBeVisible();
  await expect(panel.getByLabel("Total attempt cap")).toBeVisible();
  await expect(panel.getByTestId("exam-calendar")).toBeVisible();
  await expect(panel.getByTestId("exam-calendar-summary")).toContainText(
    "study days",
  );
  await expect(panel.getByLabel("Preset IDs")).toBeVisible();
  await expect(panel.getByLabel("Tags")).toBeVisible();
  await expect(panel.getByLabel("Card IDs", { exact: true })).toBeVisible();
  await expect(panel.getByLabel("Exclude card IDs")).toBeVisible();
  const personalized = panel.getByTestId("personalized-model-toggle");
  await expect(personalized).not.toBeChecked();

  const startDay = await panel.getByTestId("exam-start-date").inputValue();
  expect(startDay).toBe(localDate(0));

  const offDay = localDate(1);
  await panel.locator(`[data-date="${offDay}"]`).click();
  await expect(panel.getByTestId("exam-calendar-summary")).toContainText(
    "1 off",
  );

  await panel.getByLabel("Total attempt cap").fill("900");

  await panel.getByRole("button", { name: "Create plan" }).click();
  const result = page.getByTestId("exam-plan-result");
  await expect(result).toBeVisible({ timeout: 30_000 });
  await expect(result).toContainText("feasible");

  expect(createBodies).toHaveLength(1);
  expect(createBodies[0]).toMatchObject({
    total_attempt_cap: 900,
    blackout_dates: [offDay],
    allowed_study_dates: null,
    personalized_model: false,
    scope: { include_new_cards: false },
  });
  expect(createBodies[0]).toHaveProperty("plan_start_at");
  await expect(page.getByTestId("grade-model-notice").first()).toContainText(
    "Generic preset active",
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

test("expands weekday caps and a day cap into a complete map", async ({
  page,
}) => {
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

  const startDay = await panel.getByTestId("exam-start-date").inputValue();
  const examAt = await panel.getByTestId("exam-date").inputValue();
  const examDay = examAt.slice(0, 10);
  const windowLength = daysBetween(startDay, examDay);

  await panel.getByLabel("Sunday", { exact: true }).fill("40");

  const overrideDay = localDate(1);
  await panel.getByTestId("exam-calendar-mode-cap").click();
  await panel.locator(`[data-date="${overrideDay}"]`).click();
  await panel.getByLabel("Day cap").fill("120");

  await panel.getByRole("button", { name: "Create plan" }).click();
  await expect(page.getByTestId("exam-plan-result")).toBeVisible({
    timeout: 30_000,
  });

  expect(createBodies).toHaveLength(1);
  const body = createBodies[0] as {
    daily_attempt_cap: number | null;
    daily_attempt_caps: Record<string, number>;
    blackout_dates: string[];
  };
  expect(body.daily_attempt_cap).toBeNull();
  expect(body.blackout_dates).toEqual([]);
  expect(Object.keys(body.daily_attempt_caps)).toHaveLength(windowLength);
  expect(body.daily_attempt_caps[overrideDay]).toBe(120);
  let firstSunday = startDay;
  for (let index = 0; index < 7 && !isSunday(firstSunday); index += 1) {
    firstSunday = addDays(firstSunday, 1);
  }
  if (firstSunday < examDay) {
    expect(body.daily_attempt_caps[firstSunday]).toBe(40);
  }
});

test("rejects a window over twelve months before posting", async ({ page }) => {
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

  const startDay = await panel.getByTestId("exam-start-date").inputValue();
  await panel
    .getByTestId("exam-date")
    .fill(localDateTime(400, 9));
  expect(startDay).toBe(localDate(0));

  await panel.getByRole("button", { name: "Create plan" }).click();

  await expect(panel.getByRole("alert")).toContainText("12 months");
  expect(createBodies).toHaveLength(0);
});
