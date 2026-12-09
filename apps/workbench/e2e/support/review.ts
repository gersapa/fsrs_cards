import { expect, type Page } from "@playwright/test";

/**
 * Wait for the Review pane's first card.
 *
 * Review no longer has a pre-flight summary, so this only confirms the card
 * surface is ready. Tests that exercise a session with no card can still rely
 * on the empty or completion state.
 */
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
