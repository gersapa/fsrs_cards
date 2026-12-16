import { expect, type Locator, type Page } from "@playwright/test";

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

/**
 * Reveal the floating Review header's controls (scope chip, Stats, Pause,
 * Help). The header starts as a collapsed count chip and expands on hover.
 */
export async function showReviewControls(review: Locator): Promise<void> {
  // The floating header's container does not take pointer events; its count
  // chip does, and hovering it expands the controls.
  const chip = review.locator("header button[aria-expanded]").first();
  await expect(chip).toBeVisible();
  await chip.hover();
  await expect(
    review.getByRole("region", { name: "Review controls" }),
  ).toBeVisible();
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
