import { expect, type Page } from "@playwright/test";

/**
 * Wait for the Review pane's first card.
 *
 * Review no longer has a pre-flight summary, so this only confirms the card
 * surface is ready. Tests that exercise a session with no card can still rely
 * on the empty or completion state.
 */
/**
 * Turn the "Next card" pause on or off. The setting is account-level in the
 * shared E2E library, so a spec that assumes the default must assert this
 * rather than inherit another file's choice.
 */
export async function setReviewPause(
  page: Page,
  enabled: boolean,
): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const toggle = page
    .getByTestId("settings-panel")
    .getByTestId("review-next-card-toggle");
  await expect(toggle).toBeVisible();
  if (enabled) {
    await toggle.check();
    await expect(toggle).toBeChecked();
  } else {
    await toggle.uncheck();
    await expect(toggle).not.toBeChecked();
  }
}

export async function dismissReviewSummary(page: Page): Promise<void> {
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(
    review
      .getByRole("button", { name: "Show answer" })
      .or(review.getByTestId("review-complete"))
      .or(review.getByTestId("review-empty")),
  ).toBeVisible();
}
