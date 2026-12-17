import { expect, test } from "./fixtures/test";

import { openOverviewFromDecksMenu } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
} from "./support/sessions";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test("review action bar geometry and shortcuts in the stream", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  // Scope the stream to a fresh deck so the created card is the first (only)
  // due card, independent of what other specs left in the shared library.
  const deckName = `Action bar deck ${stamp}`;
  const deckId = await createDeck(request, deckName);
  const front = `Action bar card ${stamp}`;
  await createCard(request, deckId, front);

  await endAllSessions(request);
  await raiseDailyLimits(request);

  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: deckName, exact: true })
    .click();
  await overview.getByRole("button", { name: "Study Now" }).click();

  const review = page.getByTestId("review-panel");
  // Review opens directly on the card; there is no pre-flight summary.
  await expect(review.getByText(front)).toBeVisible();
  const show = review.getByRole("button", { name: "Show answer" });
  await expect(show).toBeVisible();
  const showBox = await show.boundingBox();
  expect(showBox).not.toBeNull();
  // Slim chrome caps the centered action slot at 480px and may shrink it to
  // reserve room for the docked meta and timer in a narrower pane.
  expect(showBox!.width).toBeGreaterThanOrEqual(240);
  expect(showBox!.width).toBeLessThanOrEqual(480);
  expect(showBox!.height).toBeCloseTo(38, 0);

  await show.click();
  const again = review.getByRole("button", { name: /Again/ });
  const easy = review.getByRole("button", { name: /Easy/ });
  const againBox = await again.boundingBox();
  const easyBox = await easy.boundingBox();
  expect(againBox).not.toBeNull();
  expect(easyBox).not.toBeNull();
  expect(againBox!.width).toBeCloseTo(easyBox!.width, 0);
  expect(againBox!.height).toBeCloseTo(38, 0);
  expect(againBox!.height).toBeCloseTo(showBox!.height, 0);
  const rowWidth = easyBox!.x + easyBox!.width - againBox!.x;
  expect(showBox!.width).toBeCloseTo(rowWidth, 0);
  expect((rowWidth - 3 * 8) / 4).toBeCloseTo(againBox!.width, 0);

  // The card tools still work beside the action row.
  await review.getByRole("button", { name: "Card actions" }).click();
  const cardActions = page.getByRole("dialog", { name: "Card actions" });
  await expect(cardActions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cardActions).toHaveCount(0);

  await review.getByText("History answer").click();
  await page.keyboard.press("Alt+c");
  await expect
    .poll(() =>
      page.evaluate(() =>
        navigator.clipboard
          .readText()
          .then((text) => text.replace(/\r\n/g, "\n")),
      ),
    )
    .toBe(`${front}\n\nHistory answer`);
  await expect(page.getByTestId("status-hint")).toHaveText("Card copied");

  // Escape on the answer side cancels back to the question side.
  await page.keyboard.press("Escape");
  await expect(show).toBeVisible();

  // Leaving either presentation mode must not break the front-to-Overview
  // Escape: the first Escape leaves the mode, the next leaves Review.
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "normal");

  // The ungraded front abandons the repetition and returns to the Overview.
  await page.keyboard.press("Escape");
  await expect(overview).toBeVisible();
});
