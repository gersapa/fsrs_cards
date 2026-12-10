import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

async function setReviewPause(page: Page, enabled: boolean): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const toggle = page
    .getByTestId("settings-panel")
    .getByTestId("review-next-card-toggle");
  await expect(toggle).toBeVisible();
  if (enabled) {
    await toggle.check();
    await expect(toggle).toBeChecked();
  } else {
    await toggle.uncheck();
    await expect(toggle).not.toBeChecked();
  }
}

async function openReview(page: Page): Promise<ReturnType<Page["getByTestId"]>> {
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  return review;
}

/** Read the queue order the server will serve from the active set. */
async function sessionOrder(
  request: APIRequestContext,
  frontByCard: Record<string, string>,
): Promise<string[]> {
  const response = await request.get(`/v1/sessions/active`);
  expect(response.ok()).toBeTruthy();
  const state = (await response.json()) as {
    items: Array<{ card_id: string; ordinal: number }>;
  };
  return [...state.items]
    .sort((left, right) => left.ordinal - right.ordinal)
    .map((item) => frontByCard[item.card_id]!)
    .filter(Boolean);
}

async function historyLength(
  request: APIRequestContext,
  cardId: string,
): Promise<number> {
  const response = await request.get(`/v1/cards/${cardId}/history`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as unknown[]).length;
}

/**
 * The history key listener is rebound in a passive effect after the review
 * surface advances to the next card. Wait two frames so an arrow pressed right
 * after the card text appears is not sent during the rebind gap.
 */
async function settleReviewFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
});

test("a past card stays ungradeable, flips sides, and returns to the live card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `History peek deck ${suffix}`);
  const first = `History peek A ${suffix}`;
  const second = `History peek B ${suffix}`;
  const firstId = await createCard(request, deckId, first);
  const secondId = await createCard(request, deckId, second);
  await startSession(request, deckId);
  const [shown, live] = await sessionOrder(request, {
    [firstId]: first,
    [secondId]: second,
  });
  const shownId = shown === first ? firstId : secondId;

  await page.goto("/");
  await setReviewPause(page, true);
  const review = await openReview(page);
  await expect(review.getByText(shown!)).toBeVisible();

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();
  await review.getByTestId("review-next").click();
  await expect(review.getByText(live!)).toBeVisible();
  await expect(review.getByTestId("review-peek")).toHaveCount(0);

  await settleReviewFrame(page);
  await page.keyboard.press("ArrowLeft");
  const peek = review.getByTestId("review-peek");
  const peekCard = review.getByTestId("review-peek-card");
  await expect(peek).toBeVisible();
  await expect(peek).toContainText("Past card 1 of 1");
  await expect(peek).toContainText("past card");
  await expect(review.getByTestId("review-peek-return")).toBeVisible();
  await expect(review.getByRole("button", { name: /Good/ })).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Show answer" })).toHaveCount(0);
  // The trio targets the stored card; only ratings stay locked.
  await expect(
    review.getByRole("button", { name: "Card actions", exact: true }),
  ).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Card properties", exact: true }),
  ).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Stats", exact: true }),
  ).toHaveCount(0);

  // The past card opens on its answer and has its own Front/Back control.
  await expect(review.getByTestId("review-peek-side-back")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(review.getByTestId("review-peek-side-front")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(peekCard.getByText(shown!)).toBeVisible();

  // Ratings and shortcuts stay locked on the past card; writes go through its
  // own tools, which target the stored card.
  const before = await historyLength(request, shownId);
  await page.keyboard.press("1");
  await page.keyboard.press("Alt+B");
  await page.waitForTimeout(250);
  expect(await historyLength(request, shownId)).toBe(before);
  const burial = await request.get(`/v1/cards/${shownId}/burial`);
  expect(burial.ok()).toBeTruthy();
  expect(((await burial.json()) as { buried: boolean }).buried).toBe(false);
  await expect(peek).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(peek).toHaveCount(0);
  await expect(review.getByText(live!)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();

  // Escape is the innermost layer: it also returns to the live card.
  await page.keyboard.press("ArrowLeft");
  await expect(peek).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("a past card offers card properties and actions without touching the live card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Peek tools deck ${suffix}`);
  const first = `Peek tools A ${suffix}`;
  const second = `Peek tools B ${suffix}`;
  const firstId = await createCard(request, deckId, first);
  const secondId = await createCard(request, deckId, second);
  await startSession(request, deckId);
  const [shown, live] = await sessionOrder(request, {
    [firstId]: first,
    [secondId]: second,
  });
  const shownId = shown === first ? firstId : secondId;
  const liveId = shown === first ? secondId : firstId;

  await page.goto("/");
  await setReviewPause(page, true);
  const review = await openReview(page);
  await expect(review.getByText(shown!)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();
  await review.getByTestId("review-next").click();
  await expect(review.getByText(live!)).toBeVisible();

  await settleReviewFrame(page);
  await page.keyboard.press("ArrowLeft");
  await expect(review.getByTestId("review-peek")).toBeVisible();

  // The shortcuts act on the past card's tools; S has no past-card surface.
  await page.keyboard.press("s");
  await expect(
    page.getByRole("dialog", { name: "Card info" }),
  ).toHaveCount(0);
  await expect(review.getByTestId("review-peek")).toBeVisible();

  await page.keyboard.press("f");
  const peekPalette = review.getByTestId("flag-palette");
  await expect(peekPalette).toBeVisible();
  await expect(
    peekPalette.getByRole("menuitemradio", { name: "No flag" }),
  ).toBeFocused();
  await page.keyboard.press("f");
  await expect(peekPalette).toBeVisible();
  await expect(
    peekPalette.getByRole("menuitemradio", { name: "Red" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(peekPalette).toHaveCount(0);

  // Importance writes the stored card, not the live one.
  await page.keyboard.press("p");
  const properties = page.getByTestId("card-properties-menu");
  await expect(properties).toBeVisible();
  await properties.getByRole("menuitemradio", { name: /^A — / }).click();
  await expect
    .poll(async () => {
      const response = await request.get(`/v1/cards/${shownId}/importance`);
      return ((await response.json()) as { tier: string }).tier;
    })
    .toBe("a");
  await expect(
    review.getByTestId("review-peek-card").getByText(/Importance: Vital/),
  ).toBeVisible();

  // Retention writes the same card and reads back on the next open.
  await page.keyboard.press("p");
  await expect(properties).toBeVisible();
  await properties.getByRole("menuitemradio", { name: "85%", exact: true }).click();
  await expect
    .poll(async () => {
      const response = await request.get(`/v1/cards/${shownId}/retention`);
      return ((await response.json()) as { source: string; retention: number })
        .retention;
    })
    .toBe(0.85);

  // The past card's actions menu buries it and leaves the live card alone.
  await page.keyboard.press("m");
  const menu = review.getByRole("dialog", { name: "Card actions" });
  await expect(menu).toBeVisible();
  await expect(
    menu.getByRole("button", { name: /^Undo/ }),
  ).toBeDisabled();
  await menu.getByRole("button", { name: "Bury card", exact: true }).click();
  await expect
    .poll(async () => {
      const response = await request.get(`/v1/cards/${shownId}/burial`);
      return ((await response.json()) as { buried: boolean }).buried;
    })
    .toBe(true);
  await expect(review.getByTestId("review-peek")).toBeVisible();
  const liveBurial = await request.get(`/v1/cards/${liveId}/burial`);
  expect(((await liveBurial.json()) as { buried: boolean }).buried).toBe(false);

  // Returning to live keeps the live card unrevealed and gradable.
  await page.keyboard.press("Escape");
  await expect(review.getByTestId("review-peek")).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
  await expect(review.getByText(live!)).toBeVisible();
});

test("ArrowLeft walks older graded cards and ArrowRight returns to live", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `History walk deck ${suffix}`);
  const fronts = [
    `History walk A ${suffix}`,
    `History walk B ${suffix}`,
    `History walk C ${suffix}`,
  ];
  const cardIds = [
    await createCard(request, deckId, fronts[0]!),
    await createCard(request, deckId, fronts[1]!),
    await createCard(request, deckId, fronts[2]!),
  ];
  await startSession(request, deckId);
  const order = await sessionOrder(
    request,
    Object.fromEntries(cardIds.map((cardId, index) => [cardId, fronts[index]!])),
  );
  const [oldest, middle, newest] = order;

  await page.goto("/");
  const review = await openReview(page);
  await expect(review.getByText(oldest!)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByText(middle!)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByText(newest!)).toBeVisible();

  const peek = review.getByTestId("review-peek");
  await settleReviewFrame(page);
  await page.keyboard.press("ArrowLeft");
  await expect(peek).toContainText("Past card 2 of 2");
  await page.keyboard.press("Space");
  await expect(
    review.getByTestId("review-peek-card").getByText(middle!),
  ).toBeVisible();

  await page.keyboard.press("ArrowLeft");
  await expect(peek).toContainText("Past card 1 of 2");
  await expect(
    review.getByTestId("review-peek-card").getByText(oldest!),
  ).toBeVisible();

  // The oldest entry clamps; the live card is still one step to the right.
  await page.keyboard.press("ArrowLeft");
  await expect(peek).toContainText("Past card 1 of 2");

  await page.keyboard.press("ArrowRight");
  await expect(peek).toContainText("Past card 2 of 2");
  await expect(
    review.getByTestId("review-peek-card").getByText(middle!),
  ).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(peek).toHaveCount(0);
  await expect(review.getByText(newest!)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("a Quick Find Cram grade joins the past-card trail and returns to the live card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find history ${suffix}`);
  const first = `Quick Find history A ${suffix}`;
  const second = `Quick Find history B ${suffix}`;
  const firstId = await createCard(request, deckId, first);
  const secondId = await createCard(request, deckId, second);
  await startSession(request, deckId);
  const [live, target] = await sessionOrder(request, {
    [firstId]: first,
    [secondId]: second,
  });
  const targetId = target === first ? firstId : secondId;

  await page.goto("/");
  const review = await openReview(page);
  await expect(review.getByText(live!)).toBeVisible();

  // With a set active, Quick Find grades the other card as Cram.
  await page.keyboard.press("Control+f");
  const window = page.getByTestId("quick-find-window");
  await expect(window).toBeVisible();
  await window.getByLabel("Find cards", { exact: true }).fill(target!);
  await expect(window.getByTestId("quick-find-result").first()).toBeVisible();
  await expect(window.getByTestId("quick-find-preview")).toContainText(target!);
  await window.getByTestId("quick-find-grade-button").click();
  await expect(window.getByTestId("quick-find-mode")).toHaveText(
    "Cram (practice)",
  );
  await window.getByRole("button", { name: "Show answer" }).click();
  await window
    .getByTestId("quick-find-ratings")
    .getByRole("button", { name: "Good" })
    .click();
  await expect(window.getByTestId("quick-find-notice")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await expect(review.getByText(live!)).toBeVisible();
  await expect.poll(() => historyLength(request, targetId)).toBe(1);

  // The appended grade is one step left of the live card, like any other.
  await settleReviewFrame(page);
  const peek = review.getByTestId("review-peek");
  await page.keyboard.press("ArrowLeft");
  await expect(peek).toContainText("Past card 1 of 1");
  await expect(
    review.getByTestId("review-peek-card").getByText(target!),
  ).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(peek).toHaveCount(0);
  await expect(review.getByText(live!)).toBeVisible();
});

test("the review history dialog shows the card frame dates", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `History frame deck ${suffix}`);
  const front = `History frame ${suffix}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await setReviewPause(page, true);
  const reviewPanel = await openReview(page);
  await expect(reviewPanel.getByText(front)).toBeVisible();

  await reviewPanel.getByRole("button", { name: "Show answer" }).click();
  await reviewPanel.getByRole("button", { name: /Good/ }).click();
  await expect(reviewPanel.getByTestId("review-next")).toBeVisible();
  await settleReviewFrame(page);

  await page.keyboard.press("Alt+h");
  const dialog = page.getByRole("dialog", { name: "Review history" });
  await expect(dialog).toBeVisible();

  const meta = dialog.getByTestId("review-history-meta");
  await expect(meta).toContainText("Added");
  await expect(meta).toContainText("Edited");
  await expect(meta).toContainText("First review");
  await expect(meta).toContainText("Last review");

  const dates = meta.locator("time");
  await expect(dates).toHaveCount(4);
  for (let index = 0; index < 4; index += 1) {
    await expect(dates.nth(index)).toHaveText(/^\d{4}\.\d{2}\.\d{2}$/);
  }
  await expect(dialog.getByTestId("review-history-next")).toBeVisible();
});
