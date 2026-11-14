import { expect, type Page } from "@playwright/test";

/**
 * Dismiss the Review pre-flight summary and open the first card.
 *
 * The summary now appears on every Review open. Tests that are about the card
 * itself call this helper; tests that assert the summary use
 * `openActivityPanel(..., { keepSummary: true })` instead.
 */
export async function dismissReviewSummary(page: Page): Promise<void> {
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  const next = review.getByTestId("review-summary-next");
  await expect(
    review
      .getByTestId("review-summary")
      .or(review.getByRole("button", { name: "Show answer" })),
  ).toBeVisible();
  if ((await next.count()) > 0) {
    await next.click();
  }
}
