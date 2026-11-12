import { expect, test } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";

import { openActivityPanel } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  startSession,
} from "./support/sessions";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

async function enableGate(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("settings-panel");
  const toggle = settings.getByTestId("review-next-card-toggle");
  await expect(toggle).toBeVisible();
  await toggle.check();
  await expect(toggle).toBeChecked();
}

async function openReview(page: Page): Promise<ReturnType<Page["getByTestId"]>> {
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
  const created = await request.post(`${API}/v1/notes`, {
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

test("without the gate the next front appears immediately", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `No gate deck ${suffix}`);
  await createCard(request, deckId, `No gate card ${suffix}`);
  await startSession(request, deckId);

  await page.goto("/");
  const review = await openReview(page);
  await expect(review.getByText(`No gate card ${suffix}`)).toBeVisible();
  await expect(review.getByTestId("review-next")).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("the gate hides each front until Next card, and survives a reload", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Gate deck ${suffix}`);
  const first = `First gated card ${suffix}`;
  const second = `Second gated card ${suffix}`;
  await createCard(request, deckId, first);
  await createCard(request, deckId, second);
  await startSession(request, deckId);

  await page.goto("/");
  await enableGate(page);
  const review = await openReview(page);

  // The first card is gated: no front, no answer control, actions still there.
  await expect(review.getByTestId("review-next-gate")).toBeVisible();
  await expect(review.getByText(first)).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Show answer" })).toHaveCount(0);
  await expect(
    review.getByRole("button", { name: "Card actions", exact: true }),
  ).toBeVisible();

  await review.getByTestId("review-next").click();
  await expect(review.getByText(first)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
  await review.getByRole("button", { name: /Good/ }).click();

  // The rating advances the queue, and the next front is gated again.
  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.getByText(second)).toHaveCount(0);
  await review.getByTestId("review-next").click();
  await expect(review.getByText(second)).toBeVisible();

  // The preference is profile-local and survives a reload.
  await page.reload();
  const reloaded = await openReview(page);
  await expect(reloaded.getByTestId("review-next")).toBeVisible();
  await expect(reloaded.getByText(second)).toHaveCount(0);
  await reloaded.getByTestId("review-next").click();
  await expect(reloaded.getByText(second)).toBeVisible();
});

test("Space and Enter open the card as well as revealing and rating it", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Keyboard gate deck ${suffix}`);
  await createCard(request, deckId, `Space card ${suffix}`);
  await createCard(request, deckId, `Enter card ${suffix}`);
  await startSession(request, deckId);

  await page.goto("/");
  await enableGate(page);
  const review = await openReview(page);

  await expect(review.getByTestId("review-next")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(review.getByText(`Space card ${suffix}`)).toBeVisible();
  await page.keyboard.press("Space");
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
  await page.keyboard.press("Space");

  await expect(review.getByTestId("review-next")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(review.getByText(`Enter card ${suffix}`)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
  await page.keyboard.press("Enter");

  // The shared library may hold other cards, so assert this card is gone
  // rather than that the whole queue is empty.
  await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);
  await expect(review.getByText(`Enter card ${suffix}`)).toHaveCount(0);
});

test("the ready wait is not counted as study time", async ({ page, request }) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Timer gate deck ${suffix}`);
  const cardId = await createCard(request, deckId, `Timer card ${suffix}`);
  await startSession(request, deckId);

  await page.goto("/");
  await enableGate(page);
  const review = await openReview(page);
  await expect(review.getByTestId("review-next")).toBeVisible();

  // Wait on the ready screen, then open and rate quickly.
  await page.waitForTimeout(2000);
  await review.getByTestId("review-next").click();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  // The submit finished when the rating controls are gone; the stream may
  // then show an unrelated card from the shared library.
  await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);
  await expect
    .poll(async () => {
      const response = await request.get(
        `${API}/v1/cards/${cardId}/history`,
      );
      const logs = (await response.json()) as unknown[];
      return logs.length;
    })
    .toBeGreaterThan(0);

  const response = await request.get(`${API}/v1/cards/${cardId}/history`);
  expect(response.ok()).toBeTruthy();
  const logs = (await response.json()) as Array<{ duration_ms: number }>;
  const latest = logs[logs.length - 1];
  expect(latest).toBeTruthy();
  // A clock started at card load would include the 2s wait.
  expect(latest!.duration_ms).toBeLessThan(1800);
});

test("multiple-choice options are served only after the card opens", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Gate MC deck ${suffix}`);
  const prompt = `Gate MC prompt ${suffix}`;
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
  await enableGate(page);
  const review = await openReview(page);
  await expect(review.getByTestId("review-next")).toBeVisible();
  await page.waitForTimeout(400);
  expect(serves).toBe(0);

  await review.getByTestId("review-next").click();
  await expect(review.getByText(`${prompt} correct`)).toBeVisible();
  await expect.poll(() => serves).toBeGreaterThan(0);
});

test("closing the floating Deck Options window returns to the gate", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Gate options deck ${suffix}`);
  const front = `Options gated card ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await enableGate(page);
  const review = await openReview(page);
  await review.getByTestId("review-next").click();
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

  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.getByText(front)).toHaveCount(0);
});
