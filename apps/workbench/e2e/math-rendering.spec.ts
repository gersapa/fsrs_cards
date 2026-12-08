import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
});

test("renders inline and display LaTeX on card faces", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Math deck ${stamp}`);
  const front = String.raw`NNT is \(1/ARR\) ${stamp}`;
  const back = String.raw`Formula
\[ \boxed{NNT=\frac{1}{ARR}} \]`;
  await createCard(request, deckId, front, back);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");

  await expect(review.locator(".katex").first()).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.locator(".katex-display").first()).toBeVisible();
});

test("leaves dollar amounts as text", async ({ page, request }) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const stamp = Date.now();
  const deckId = await createDeck(request, `Currency deck ${stamp}`);
  await createCard(request, deckId, `costs $5 vs $10 ${stamp}`);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");

  await expect(
    review.getByText("costs $5 vs $10", { exact: false }),
  ).toBeVisible();
  await expect(review.locator(".katex")).toHaveCount(0);
});
