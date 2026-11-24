import { expect, test } from "./fixtures/test";
import { openActivityPanel } from "./support/activity";

function calibrationExport(userId: string, count = 60): string {
  const ratings = ["AGAIN", "HARD", "GOOD", "EASY"];
  const start = Date.UTC(2026, 0, 1);
  const observations = Array.from({ length: count }, (_, index) => {
    const instant = new Date(start + index * 3_600_000);
    return {
      card_id: `card-${index % 5}`,
      review_time: instant.toISOString(),
      study_day: instant.toISOString().slice(0, 10),
      rating: ratings[index % ratings.length],
      state_before: "REVIEW",
      state_after: "REVIEW",
      sequence: index,
      log_id: `log-${index}`,
      elapsed_study_days: 0,
      elapsed_engine_days: 0,
    };
  });
  return JSON.stringify({
    schema: "exam_calibration_observations/1",
    generated_at: new Date(start).toISOString(),
    source: "real",
    personalized: false,
    user_id: userId,
    window: { since: null, until: null },
    include_post_reset: false,
    count,
    eligible_count: count,
    total_count: count,
    excluded_post_reset: 0,
    minimum_data: {
      minimum_observations: 50,
      eligible_observations: count,
      meets_minimum: true,
    },
    observations,
    reset_boundaries: [],
    real_fitting: {
      gated: true,
      statement: "personalized fitting is opt-in and sample-gated",
    },
    warnings: [],
  });
}

test("loads a calibration export and plans from the stored model", async ({
  page,
  api,
}) => {
  const profile = await api.get("/v1/profiles/status");
  expect(profile.ok()).toBe(true);
  const { user_id: userId } = (await profile.json()) as { user_id: string };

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

  await panel.getByTestId("grade-model-file").setInputFiles({
    name: "calibration.json",
    mimeType: "application/json",
    buffer: Buffer.from(calibrationExport(userId)),
  });

  await expect(
    panel.getByText("Loaded a personalized model from 60 observations."),
  ).toBeVisible({ timeout: 30_000 });
  const stored = panel.getByTestId("grade-model-select");
  await expect(stored).not.toHaveValue("");
  const artifactId = await stored.inputValue();

  await panel.getByLabel("Optimizer").selectOption("monte_carlo");
  await panel.getByRole("button", { name: "Create plan" }).click();
  await expect(page.getByTestId("exam-plan-result")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId("grade-model-notice").first()).toContainText(
    "Experimental: small sample",
  );

  expect(createBodies).toHaveLength(1);
  expect(createBodies[0]).toMatchObject({
    grade_model_artifact_id: artifactId,
    optimizer: "monte_carlo",
  });
});
