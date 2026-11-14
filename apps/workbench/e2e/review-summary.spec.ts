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

test("the summary appears first and its Next card opens the first front", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Summary deck ${suffix}`);
  const front = `Summary card ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review", { keepSummary: true });
  const review = page.getByTestId("review-panel");
  await expect(review.getByTestId("review-summary")).toBeVisible();
  await expect(review.getByText(front)).toHaveCount(0);

  await review.getByTestId("review-summary-next").click();
  await expect(review.getByTestId("review-summary")).toHaveCount(0);
  await expect(review.getByText(front)).toBeVisible();
});

test("Escape stops the front without a log, then walks gate to summary", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Escape deck ${suffix}`);
  const front = `Escape card ${suffix}`;
  const cardId = await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  // The default helper dismisses the summary and opens the first front.
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  // Escape on the front arms the one-off gate, even with the setting off.
  await page.keyboard.press("Escape");
  await expect(review.getByTestId("review-next-gate")).toBeVisible();
  await expect(review.getByText(front)).toHaveCount(0);

  // No review was logged and no scheduling state was written.
  const history = await request.get(`/v1/cards/${cardId}/history`);
  expect(history.ok()).toBeTruthy();
  expect(await history.json()).toHaveLength(0);

  // Escape on the gate returns to the summary; the same card stays next.
  await page.keyboard.press("Escape");
  await expect(review.getByTestId("review-summary")).toBeVisible();
  await review.getByTestId("review-summary-next").click();
  await expect(review.getByText(front)).toBeVisible();

  // Escape on the summary does nothing; the hierarchy tops out there.
  await page.keyboard.press("Escape"); // front -> gate
  await expect(review.getByTestId("review-next-gate")).toBeVisible();
  await page.keyboard.press("Escape"); // gate -> summary
  const summary = review.getByTestId("review-summary");
  await expect(summary).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(summary).toBeVisible();
});

test("an overlay closes before the review hierarchy advances", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Overlay deck ${suffix}`);
  const front = `Overlay card ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  await review
    .getByRole("button", { name: "Card actions", exact: true })
    .click();
  const actions = review.getByRole("dialog", { name: "Card actions" });
  await expect(actions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);
  // The card is still on its front; Escape did not advance to the gate.
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByTestId("review-next-gate")).toHaveCount(0);

  await review.getByRole("button", { name: "Show answer" }).focus();
  await page.keyboard.press("Escape");
  await expect(review.getByTestId("review-next-gate")).toBeVisible();
});
