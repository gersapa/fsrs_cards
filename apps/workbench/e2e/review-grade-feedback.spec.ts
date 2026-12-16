import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { setReviewPause } from "./support/review";
import {
  cardHistory,
  createCard,
  createDeck,
  endAllSessions,
  startSession,
} from "./support/sessions";

async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("grade-feedback-settings")).toBeVisible();
}

async function setGradeDelay(
  page: Page,
  value: number,
  expected = value,
): Promise<void> {
  await openSettings(page);
  const input = page.getByTestId("grade-feedback-delay");
  await input.fill(String(value));
  await input.blur();
  await expect(input).toHaveValue(String(expected));
}

async function openReview(
  page: Page,
): Promise<ReturnType<Page["getByTestId"]>> {
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  return review;
}

async function seedDeck(
  request: APIRequestContext,
  prefix: string,
): Promise<{ first: string; second: string; firstId: string; secondId: string }> {
  const stamp = Date.now();
  const deckId = await createDeck(request, `${prefix} deck ${stamp}`);
  const first = `${prefix} card A ${stamp}`;
  const second = `${prefix} card B ${stamp}`;
  const firstId = await createCard(request, deckId, first);
  const secondId = await createCard(request, deckId, second);
  await startSession(request, deckId);
  return { first, second, firstId, secondId };
}

async function shownAndHidden(
  review: ReturnType<Page["getByTestId"]>,
  first: string,
  second: string,
): Promise<{ shown: string; hidden: string; shownFirst: boolean }> {
  await expect
    .poll(
      async () =>
        (await review.getByText(first).count()) +
        (await review.getByText(second).count()),
    )
    .toBe(1);
  const shownFirst = (await review.getByText(first).count()) === 1;
  return {
    shown: shownFirst ? first : second,
    hidden: shownFirst ? second : first,
    shownFirst,
  };
}

test.afterEach(async ({ page, request }) => {
  await endAllSessions(request);
  await page.goto("/");
  await openSettings(page);
  const settings = page.getByTestId("settings-panel");
  const input = settings.getByTestId("grade-feedback-delay");
  await input.fill("300");
  await input.blur();
  const pause = settings.getByTestId("review-next-card-toggle");
  if (await pause.isChecked()) {
    await pause.uncheck();
  }
});

test("a grade highlights the chosen button and holds the next card while the review is already written", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const { first, second, firstId, secondId } = await seedDeck(
    request,
    "Feedback click",
  );

  await page.goto("/");
  await setGradeDelay(page, 1500);
  const review = await openReview(page);
  const { hidden, shownFirst } = await shownAndHidden(review, first, second);
  const shownId = shownFirst ? firstId : secondId;

  await review.getByRole("button", { name: "Show answer" }).click();
  const ratings = review.getByTestId("review-ratings");
  await ratings.getByRole("button", { name: /Good/ }).click();

  // The chosen button is highlighted immediately, the review is persisted,
  // and the next card still waits for the configured delay.
  const confirmed = review.locator('[data-grade-confirm="true"]');
  await expect(confirmed).toHaveCount(1);
  await expect(confirmed).toHaveAttribute("data-rating", "3");
  await expect
    .poll(async () => (await cardHistory(request, shownId)).length, {
      timeout: 1000,
    })
    .toBe(1);
  await page.waitForTimeout(300);
  await expect(review.getByText(hidden)).toHaveCount(0);
  await expect(review.getByText(hidden)).toBeVisible({ timeout: 5000 });
  await expect(confirmed).toHaveCount(0);

  // A rating key gets the same confirmation and hold.
  await review.getByRole("button", { name: "Show answer" }).click();
  await page.keyboard.press("3");
  await expect(review.locator('[data-grade-confirm="true"]')).toHaveCount(1);
  await expect(review.locator('[data-grade-confirm="true"]')).toHaveAttribute(
    "data-rating",
    "3",
  );
});

test("zero delay advances immediately without a confirmation highlight", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const { first, second } = await seedDeck(request, "Feedback zero");

  await page.goto("/");
  await setGradeDelay(page, 0);
  const review = await openReview(page);
  const { hidden } = await shownAndHidden(review, first, second);

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.locator('[data-grade-confirm="true"]')).toHaveCount(0);
  await expect(review.getByText(hidden)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("the delay is capped at 2000 ms and persists for the profile", async ({
  page,
}) => {
  await page.goto("/");
  await setGradeDelay(page, 5000, 2000);
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId("grade-feedback-delay")).toHaveValue("2000");
});

test("Next card pause keeps the highlighted grade row until the delay ends", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const { first, second } = await seedDeck(request, "Feedback pause");

  await page.goto("/");
  await setGradeDelay(page, 800);
  await setReviewPause(page, true);
  const review = await openReview(page);
  await shownAndHidden(review, first, second);

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.locator('[data-grade-confirm="true"]')).toHaveCount(1);
  await expect(review.getByTestId("review-next")).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(review.getByTestId("review-next")).toHaveCount(0);
  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.locator('[data-grade-confirm="true"]')).toHaveCount(0);
});
