import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Page } from "./fixtures/test";

import { openActivityPanel, openOverviewFromDecksMenu } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

async function enablePause(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("settings-panel");
  const toggle = settings.getByTestId("review-next-card-toggle");
  await expect(toggle).toBeVisible();
  await toggle.check();
  await expect(toggle).toBeChecked();
}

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

test("Review opens on the card and front Escape returns to the Overview", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckName = `Return deck ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const front = `Return card ${suffix}`;
  const cardId = await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  // No pre-flight summary: the card is the first screen.
  await expect(review.getByTestId("review-summary")).toHaveCount(0);
  await expect(review.getByText(front)).toBeVisible();
  await review.focus();

  // Escape abandons the ungraded repetition and returns to the deck Overview.
  await page.keyboard.press("Escape");
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: deckName,
    }),
  ).toBeVisible();

  // Nothing was logged.
  const history = await request.get(`/v1/cards/${cardId}/history`);
  expect(history.ok()).toBeTruthy();
  expect(await history.json()).toHaveLength(0);

  // The return remembered the previous scope for one-step Back.
  await overview.getByTestId("overview-back").click();
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: "All Decks",
    }),
  ).toBeVisible();
});

test("Escape on the answer side cancels; after a grade it returns to the Overview", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Grade return deck ${suffix}`);
  const front = `Grade return card ${suffix}`;
  const cardId = await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await enablePause(page);
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.focus();

  // Answer side: Escape cancels back to the question side and stays in Review.
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  const history = await request.get(`/v1/cards/${cardId}/history`);
  expect(await history.json()).toHaveLength(0);

  // After a grade, Escape applies the held queue and leaves for the Overview.
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("overview-panel")).toBeVisible();

  // The grade is written and the session is complete.
  await expect
    .poll(async () => {
      const response = await request.get(`/v1/cards/${cardId}/history`);
      const logs = (await response.json()) as unknown[];
      return logs.length;
    })
    .toBe(1);

  // Returning to Review shows the finished-set screen.
  await openActivityPanel(page, "Review", "Review");
  await expect(review.getByTestId("review-complete")).toBeVisible();
  await review.getByTestId("review-back-overview").click();
  await expect(page.getByTestId("overview-panel")).toBeVisible();
});

test("the Overview shows the active session block", async ({ page, request }) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Session block deck ${suffix}`);
  await createCard(request, deckId, `Session block card A ${suffix}`);
  await createCard(request, deckId, `Session block card B ${suffix}`);
  await startSession(request, deckId);

  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  const session = overview.getByTestId("overview-session");
  await expect(session).toBeVisible();
  await expect(session).toContainText("Remaining");
  await expect(session).toContainText("Planned");

  await session.getByRole("button", { name: "Open review" }).click();
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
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

  // The next Escape cancels the repetition back to the question side.
  await page.keyboard.press("Escape");
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);
});
