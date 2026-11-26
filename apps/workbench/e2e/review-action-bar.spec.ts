import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { createCard, createDeck } from "./support/sessions";

test("review action bar geometry and shortcuts in the stream", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Action bar deck ${stamp}`);
  const front = `Action bar card ${stamp}`;
  await createCard(request, deckId, front);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review", { keepSummary: true });
  const review = page.getByTestId("review-panel");
  await expect(review.getByTestId("review-summary")).toBeVisible();
  const summaryNext = review.getByTestId("review-summary-next");
  await expect(summaryNext).toBeVisible();
  const summaryNextBox = await summaryNext.boundingBox();
  expect(summaryNextBox).not.toBeNull();
  expect(summaryNextBox!.width).toBeCloseTo(504, 0);
  expect(summaryNextBox!.height).toBeCloseTo(45, 0);

  await review.focus();
  await page.keyboard.press("Enter");
  await expect(review.getByText(front)).toBeVisible();
  const show = review.getByRole("button", { name: "Show answer" });
  await expect(show).toBeVisible();
  const showBox = await show.boundingBox();
  expect(showBox).not.toBeNull();
  expect(showBox!.width).toBeCloseTo(504, 0);
  expect(showBox!.height).toBeCloseTo(45, 0);

  await show.click();
  const again = review.getByRole("button", { name: /Again/ });
  const easy = review.getByRole("button", { name: /Easy/ });
  const againBox = await again.boundingBox();
  const easyBox = await easy.boundingBox();
  expect(againBox).not.toBeNull();
  expect(easyBox).not.toBeNull();
  expect(againBox!.width).toBeCloseTo(120, 0);
  expect(easyBox!.width).toBeCloseTo(120, 0);
  expect(againBox!.height).toBeCloseTo(45, 0);
  expect(againBox!.height).toBeCloseTo(showBox!.height, 0);
  const rowWidth = easyBox!.x + easyBox!.width - againBox!.x;
  expect(showBox!.width).toBeCloseTo(rowWidth, 0);

  // The card tools still work beside the action row.
  await review.getByRole("button", { name: "Card actions" }).click();
  const cardActions = page.getByRole("dialog", { name: "Card actions" });
  await expect(cardActions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cardActions).toHaveCount(0);

  await review.getByText("History answer").click();
  await page.keyboard.press("Control+Alt+c");
  const selected = await page.evaluate(
    () => window.getSelection()?.toString() ?? "",
  );
  expect(selected).toContain("History answer");

  await page.keyboard.press("Escape");
  await expect(show).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(review.getByTestId("review-summary")).toBeVisible();
  await expect(review.getByTestId("review-summary-next")).toBeVisible();

  // Leaving either presentation mode must not break front-to-summary Escape.
  await review.getByTestId("review-summary-next").click();
  await expect(show).toBeVisible();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
  await page.keyboard.press("Escape");
  await expect(review.getByTestId("review-summary")).toBeVisible();

  await review.getByTestId("review-summary-next").click();
  await expect(show).toBeVisible();
  await page.keyboard.press("f");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  await page.keyboard.press("f");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
  await page.keyboard.press("Escape");
  await expect(review.getByTestId("review-summary")).toBeVisible();
});
