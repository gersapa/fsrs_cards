import { expect, test } from "./fixtures/test";

type TimingGlobal = {
  __FSRS_SEMANTIC_INDEX_DISABLED__?: boolean;
  __FSRS_SEMANTIC_INDEX_TIMING__?: Record<string, number>;
};

function enableIndexing(
  page: import("@playwright/test").Page,
  timing: Record<string, number>,
) {
  return page.addInitScript((values) => {
    const scope = globalThis as TimingGlobal;
    scope.__FSRS_SEMANTIC_INDEX_DISABLED__ = false;
    scope.__FSRS_SEMANTIC_INDEX_TIMING__ = values;
  }, timing);
}

test("idle maintenance indexes without opening a panel", async ({ page }) => {
  let indexCalls = 0;
  await enableIndexing(page, {
    idleMs: 120,
    activityTickMs: 20,
    autoGapMs: 10,
    statusPollMs: 60_000,
    sessionPollMs: 60_000,
  });
  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed: 0,
        total: 5,
        stale: 5,
        coverage: 0,
      },
    }),
  );
  await page.route("**/v1/retrieval/index", (route) => {
    indexCalls += 1;
    return route.fulfill({
      json: {
        processed: 5,
        indexed: 5,
        total: 5,
        remaining: 0,
        model_id: "test",
      },
    });
  });

  await page.goto("/");
  await expect(page.getByTestId("semantic-index-chip")).toBeVisible();
  await expect.poll(() => indexCalls).toBeGreaterThan(0);
});

test("the status chip opens the Browser index dialog and a manual build", async ({
  page,
}) => {
  let indexCalls = 0;
  await enableIndexing(page, {
    idleMs: 60_000,
    activityTickMs: 20,
    autoGapMs: 10,
    statusPollMs: 60_000,
    sessionPollMs: 60_000,
  });
  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed: 0,
        total: 5,
        stale: 5,
        coverage: 0,
      },
    }),
  );
  await page.route("**/v1/retrieval/index", (route) => {
    indexCalls += 1;
    return route.fulfill({
      json: {
        processed: 5,
        indexed: 5,
        total: 5,
        remaining: 0,
        model_id: "test",
      },
    });
  });

  await page.goto("/");
  const chip = page.getByTestId("semantic-index-chip");
  await expect(chip).toContainText("5 notes pending");
  await chip.click();

  await expect(page.getByTestId("browse-panel")).toBeVisible();
  const dialog = page.getByTestId("semantic-index-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("semantic-index-build").click();
  await expect.poll(() => indexCalls).toBeGreaterThan(0);
  await expect(
    dialog.getByRole("button", { name: "Close" }),
  ).toBeEnabled();
});
