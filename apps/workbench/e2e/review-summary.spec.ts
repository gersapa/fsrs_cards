import { expect, test } from "./fixtures/test";
import type { APIRequestContext } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

async function createMultipleChoiceCard(
  request: APIRequestContext,
  deckId: string,
  front: string,
): Promise<void> {
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "multiple_choice",
      deck_id: deckId,
      fields: {
        front,
        choice_1: `${front} correct`,
        choice_2: `${front} wrong`,
        correct: "a",
      },
    },
  });
  expect(created.ok()).toBeTruthy();
}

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

test("Escape opens the summary from the front and cancels the answer side", async ({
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

  // Question side: Escape returns to the pre-flight summary.
  await page.keyboard.press("Escape");
  const summary = review.getByTestId("review-summary");
  await expect(summary).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Show answer" }),
  ).toHaveCount(0);
  // Next card opens a fresh front for the same card.
  await summary.getByTestId("review-summary-next").click();
  await expect(review.getByText(front)).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Show answer" }),
  ).toBeVisible();
  await expect(summary).toHaveCount(0);

  // Answer side: Escape cancels the repetition back to the question side
  // without opening the summary.
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    review.getByRole("button", { name: "Show answer" }),
  ).toBeVisible();
  await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);
  await expect(review.getByText("History answer")).toHaveCount(0);
  await expect(review.getByTestId("review-summary")).toHaveCount(0);

  // No review was logged and no scheduling state was written.
  const history = await request.get(`/v1/cards/${cardId}/history`);
  expect(history.ok()).toBeTruthy();
  expect(await history.json()).toHaveLength(0);

  // The summary still opens on activation and ignores Escape.
  await page.getByRole("button", { name: "Split horizontally" }).click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  await review.getByRole("heading", { name: "Review", exact: true }).click();
  await expect(summary).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(summary).toBeVisible();
});

test("Escape re-serves an answered multiple-choice repetition", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Escape MC deck ${suffix}`);
  const prompt = `Escape MC prompt ${suffix}`;
  await createMultipleChoiceCard(request, deckId, prompt);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(prompt, { exact: true })).toBeVisible();
  const optionName = new RegExp(`${prompt} correct`);
  await review.getByRole("radio", { name: optionName }).check();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Correct", { exact: true })).toBeVisible();

  // Escape cancels the answered repetition and serves a fresh presentation.
  await page.keyboard.press("Escape");
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  const reServed = review.getByRole("radio", { name: optionName });
  await expect(reServed).toBeVisible();
  await expect(reServed).not.toBeChecked();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeDisabled();
  await reServed.check();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeEnabled();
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
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();

  // The first Escape closes the overlay; the answer side stays.
  await review
    .getByRole("button", { name: "Card actions", exact: true })
    .click();
  const actions = review.getByRole("dialog", { name: "Card actions" });
  await expect(actions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
  await expect(review.getByTestId("review-summary")).toHaveCount(0);

  // The next Escape cancels the repetition back to the question side.
  await page.keyboard.press("Escape");
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);
  await expect(review.getByTestId("review-summary")).toHaveCount(0);
});
