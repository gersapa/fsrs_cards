import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { runCommand } from "./support/commands";
import { dismissReviewSummary, showReviewControls } from "./support/review";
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

async function openReview(
  page: Page,
): Promise<ReturnType<Page["getByTestId"]>> {
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  return review;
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
  // The spec shares one temporary library; never leave a set behind.
  await endAllSessions(request);
});

test("without the pause the next front appears immediately", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `No pause deck ${suffix}`);
  await createCard(request, deckId, `No pause card ${suffix}`);
  await startSession(request, deckId);

  await page.goto("/");
  const review = await openReview(page);
  await expect(review.getByText(`No pause card ${suffix}`)).toBeVisible();
  await expect(review.getByTestId("review-next")).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("the setting applies to an open Review pane without hiding its card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Live pause deck ${suffix}`);
  const front = `Live paused card ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  const review = await openReview(page);
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByTestId("review-next")).toHaveCount(0);

  // Keep Review mounted in one pane and change the preference in another.
  await runCommand(page, "Split pane horizontally");
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  const settings = page.getByTestId("settings-panel");
  const toggle = settings.getByTestId("review-next-card-toggle");
  await expect(toggle).toBeVisible();
  await toggle.check();

  // The card on screen is untouched; the pause applies to the next rating.
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await expect(review.getByTestId("review-next")).toHaveCount(0);

  // Clicking back into the pane keeps the card on screen; there is no summary.
  await showReviewControls(review);
  await review.getByRole("heading", { name: "Review", exact: true }).click();
  await dismissReviewSummary(page);

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.getByText(front)).toBeVisible();
});

test("a rating leaves the graded card on screen until Next card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckName = `Study pause deck ${suffix}`;
  const first = `Study paused card A ${suffix}`;
  const second = `Study paused card B ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, first);
  await createCard(request, deckId, second);

  await page.goto("/");
  await enablePause(page);
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks", exact: true })
    .click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: deckName, exact: true })
    .click();
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await overview.getByRole("button", { name: "Study Now" }).click();

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  // Review opens directly on the first card's front.
  await expect
    .poll(
      async () =>
        (await review.getByText(first).count()) +
        (await review.getByText(second).count()),
    )
    .toBe(1);
  const shown =
    (await review.getByText(first).count()) === 1 ? first : second;
  const hidden = shown === first ? second : first;
  await expect(review.getByText(shown)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();

  // The graded card keeps its back on screen; only Next card leaves it.
  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.getByText(shown)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toHaveCount(0);
  await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);
  await expect(review.getByText(hidden)).toHaveCount(0);
  await expect(review.getByTestId("review-next-gate")).toHaveCount(0);

  // Undo lives only in the card menu; the header carries no undo control.
  await expect(review.getByRole("button", { name: "Undo grade" })).toHaveCount(0);
  await review
    .getByRole("button", { name: "Card actions", exact: true })
    .click();
  const actions = review.getByRole("dialog", { name: "Card actions" });
  await expect(
    actions.getByRole("button", { name: /Undo grade/ }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);
  await expect(review.getByTestId("review-next")).toBeVisible();

  // A card action during the pause does not pull the graded card away.
  await review.getByTestId("flag-button").click();
  await review
    .getByTestId("flag-palette")
    .getByRole("menuitemradio", { name: "Red" })
    .click();
  await expect(review.locator('[title^="Flagged:"]')).toBeVisible();
  await expect(review.locator('[title^="Flagged:"] svg')).toBeVisible();
  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.getByText(shown)).toBeVisible();

  // Escape applies the held queue and returns to the Overview for the deck.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await expect(review.getByTestId("review-next")).toHaveCount(0);

  // Returning to Review shows the following card's front.
  await openReview(page);
  await expect(review.getByText(hidden)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await expect(review.getByTestId("review-next")).toHaveCount(0);
});

test("Escape after the last grade returns to the Overview", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Last card deck ${suffix}`);
  const front = `Last card ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await enablePause(page);
  const review = await openReview(page);
  await expect(review.getByText(front)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();

  // The last grade also leaves the pause for the Overview.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await expect(review.getByTestId("review-next")).toHaveCount(0);

  // Returning to Review shows the completion screen for the finished set.
  await openReview(page);
  await expect(review.getByTestId("review-complete")).toBeVisible();
});

test("the Stats pane keeps describing the card just graded while it waits", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Paused stats deck ${suffix}`);
  await createCard(request, deckId, `Paused stats A ${suffix}`);
  await createCard(request, deckId, `Paused stats B ${suffix}`);
  await startSession(request, deckId);

  await page.goto("/");
  await enablePause(page);
  const review = await openReview(page);
  await showReviewControls(review);
  await review.getByRole("button", { name: "Stats", exact: true }).click();
  // Both cards are new, so the first one has no memory values yet.
  await expect(review.getByTestId("review-stats-sidebar")).toBeVisible();
  await expect(review.getByTestId("review-stat-due")).toHaveText("New");
  await expect(review.getByTestId("review-stat-retrievability")).toHaveText(
    "—",
  );
  await expect(review.getByTestId("review-stat-interval")).toHaveText("—");
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();

  // The graded card is still on screen, and the refreshed stats describe it.
  await expect(review.getByTestId("review-paused-stats")).toBeVisible();
  await expect(review.getByTestId("review-stat-interval")).not.toHaveText(
    "—",
  );

  // Next card switches the pane to the following card.
  await review.getByTestId("review-next").click();
  await expect(review.getByTestId("review-paused-stats")).toHaveCount(0);
  await expect(review.getByTestId("review-stat-due")).toHaveText("New");
  await expect(review.getByTestId("review-stat-interval")).toHaveText("—");
});

test("the last card of a set also waits for Next card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Last pause deck ${suffix}`);
  const front = `Last paused card ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await enablePause(page);
  const review = await openReview(page);
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();

  // The completed set's card stays up until Next card.
  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.getByText(front)).toBeVisible();
  await review.getByTestId("review-next").click();
  // The pause ends; the completed set falls back to the stream or the empty
  // view, so only the pause's absence matters here.
  await expect(review.getByTestId("review-next")).toHaveCount(0);
  await expect(review.getByText(front)).toHaveCount(0);
});

test("Space and Enter reveal, rate, and then advance from the pause", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Keyboard pause deck ${suffix}`);
  await createCard(request, deckId, `Space card ${suffix}`);
  await createCard(request, deckId, `Enter card ${suffix}`);
  await startSession(request, deckId);

  await page.goto("/");
  await enablePause(page);
  const review = await openReview(page);

  await page.keyboard.press("Space");
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(review.getByTestId("review-next")).toBeVisible();

  await page.keyboard.press("Enter");
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);

  // Finish the set so the temporary library is left clean.
  await review.getByTestId("review-next").click();
});

test("the ready wait on the pause is not counted as study time", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Timer pause deck ${suffix}`);
  const firstFront = `Timer first ${suffix}`;
  const secondFront = `Timer second ${suffix}`;
  const firstId = await createCard(request, deckId, firstFront);
  const secondId = await createCard(request, deckId, secondFront);
  await startSession(request, deckId);

  await page.goto("/");
  await enablePause(page);
  const review = await openReview(page);

  const shownFirst = (await review.getByText(firstFront).count()) === 1;
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();

  // Wait on the pause, then open and rate the next card quickly.
  await page.waitForTimeout(2000);
  await review.getByTestId("review-next").click();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();

  const secondCardId = shownFirst ? secondId : firstId;
  await expect
    .poll(async () => {
      const response = await request.get(`/v1/cards/${secondCardId}/history`);
      const logs = (await response.json()) as unknown[];
      return logs.length;
    })
    .toBeGreaterThan(0);

  const response = await request.get(`/v1/cards/${secondCardId}/history`);
  expect(response.ok()).toBeTruthy();
  const logs = (await response.json()) as Array<{ duration_ms: number }>;
  const latest = logs[logs.length - 1];
  expect(latest).toBeTruthy();
  // A clock started at the pause's Next card would include the 2s wait.
  expect(latest!.duration_ms).toBeLessThan(1800);

  await review.getByTestId("review-next").click();
});

test("multiple-choice options are served when the card is shown", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Pause MC deck ${suffix}`);
  const prompt = `Pause MC prompt ${suffix}`;
  await createMultipleChoiceCard(request, deckId, prompt);
  await startSession(request, deckId);

  let serves = 0;
  page.on("request", (event) => {
    if (
      event.method() === "POST" &&
      event.url().includes("/v1/presentations")
    ) {
      serves += 1;
    }
  });

  await page.goto("/");
  await enablePause(page);
  const review = await openReview(page);
  await expect(review.getByText(`${prompt} correct`)).toBeVisible();
  await expect.poll(() => serves).toBeGreaterThan(0);
});

test("closing the floating Deck Options window returns to the card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Pause options deck ${suffix}`);
  const front = `Options paused card ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await enablePause(page);
  const review = await openReview(page);
  await expect(review.getByText(front)).toBeVisible();

  await review
    .getByRole("button", { name: "Card actions", exact: true })
    .click();
  const actions = review.getByRole("dialog", { name: "Card actions" });
  await actions.getByRole("tab", { name: "Deck", exact: true }).click();
  await actions.getByRole("button", { name: "Options", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Deck options window" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Close deck options window" })
    .click();

  // The repetition restarts on its question side; nothing is hidden.
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await expect(review.getByTestId("review-next")).toHaveCount(0);
});
