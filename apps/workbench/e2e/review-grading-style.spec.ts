import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { createCard, createDeck } from "./support/sessions";

async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("grading-button-settings")).toBeVisible();
}

test.afterEach(async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  await page.getByTestId("grading-style-soft-wash").check();
});

test("the grading style defaults to soft wash and follows the profile setting", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Grading style deck ${stamp}`);
  const front = `Grading style card ${stamp}`;
  await createCard(request, deckId, front);

  await page.goto("/");
  await openSettings(page);
  await expect(page.getByTestId("grading-style-soft-wash")).toBeChecked();

  await page.getByTestId("grading-style-tinted-outline").check();
  await expect(page.getByTestId("grading-style-tinted-outline")).toBeChecked();

  await openActivityPanel(page, "Review", "Review", { keepSummary: true });
  const review = page.getByTestId("review-panel");
  const actionBar = review.getByTestId("review-action-bar");
  await expect(actionBar).toHaveAttribute(
    "data-grading-style",
    "tinted-outline",
  );
  await review.getByTestId("review-summary-next").click();
  await review.getByRole("button", { name: "Show answer" }).click();

  const ratings = review.getByTestId("review-ratings");
  await expect(ratings).toHaveAttribute(
    "data-grading-style",
    "tinted-outline",
  );
  const borders = await Promise.all(
    ["Again", "Hard", "Good", "Easy"].map(async (label) => {
      const button = ratings.getByRole("button", { name: new RegExp(label) });
      return button.evaluate(
        (element) => getComputedStyle(element).borderTopColor,
      );
    }),
  );
  expect(new Set(borders).size).toBe(4);
});
