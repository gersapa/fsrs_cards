import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Page } from "./fixtures/test";

import { openOverviewFromDecksMenu, selectActivity } from "./support/activity";
import { setReviewPause } from "./support/review";
import { pressStartReview } from "./support/shortcuts";
import {
  createCard,
  createDeck,
  endAllSessions,
  getActiveSession,
  listSessions,
  pauseSession,
  startSession,
} from "./support/sessions";

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
});

async function openDeckScope(page: Page, deckName: string): Promise<void> {
  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const sidebar = page.getByTestId("contextual-sidebar");
  const row = sidebar.locator(`[data-deck-name="${deckName}"]`);
  await row.locator("button[title]").first().click();
  await expect(
    page
      .getByTestId("overview-summary")
      .getByRole("heading", { name: deckName }),
  ).toBeVisible();
}

test("Ctrl+L starts the deck stream without creating a session", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckName = `Shortcut deck ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const front = `Shortcut card ${suffix}`;
  await createCard(request, deckId, front);

  await openDeckScope(page, deckName);
  await pressStartReview(page);

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByTestId("review-scope")).toContainText(deckName);
  await expect(review.getByText(front)).toBeVisible();
  expect(await getActiveSession(request)).toBeNull();
});

test("a second Ctrl+L only focuses the card already on screen", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckName = `Shortcut focus ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const front = `Shortcut focus card ${suffix}`;
  await createCard(request, deckId, front);

  await openDeckScope(page, deckName);
  await pressStartReview(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  let queueRequests = 0;
  await page.route("**/v1/review/queue**", async (route) => {
    queueRequests += 1;
    await route.continue();
  });
  await pressStartReview(page);
  await page.waitForTimeout(300);

  expect(queueRequests).toBe(0);
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByTestId("review-scope")).toContainText(deckName);
});

test("Ctrl+L on a past card returns to the active card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckName = `Shortcut trail ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const firstFront = `Shortcut trail A ${suffix}`;
  const secondFront = `Shortcut trail B ${suffix}`;
  const thirdFront = `Shortcut trail C ${suffix}`;
  await createCard(request, deckId, firstFront, "Answer A");
  await createCard(request, deckId, secondFront, "Answer B");
  await createCard(request, deckId, thirdFront, "Answer C");
  await startSession(request, deckId);

  await page.goto("/");
  await setReviewPause(page, true);
  await openDeckScope(page, deckName);
  await pressStartReview(page);
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toContainText(/Shortcut trail [ABC]/);

  // Grade two cards and advance to the third, leaving two past entries.
  for (let graded = 0; graded < 2; graded += 1) {
    await review.getByRole("button", { name: "Show answer" }).click();
    await review.getByRole("button", { name: /Good/ }).click();
    await expect(review.getByTestId("review-next")).toBeVisible();
    await review.getByTestId("review-next").click();
    await expect(
      review.getByRole("button", { name: "Show answer" }),
    ).toBeVisible();
  }
  const activeFront = ((await front.textContent()) ?? "").trim();
  expect(activeFront).toMatch(/Shortcut trail [ABC]/);

  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await page.keyboard.press("Control+ArrowLeft");
  await page.keyboard.press("Control+ArrowLeft");
  const peek = review.getByTestId("review-peek");
  await expect(peek).toBeVisible();
  await expect(review.getByTestId("review-peek-announcement")).toContainText(
    "Past card 1 of 2",
  );

  // Ctrl+L leaves the oldest past card and shows the live card the trail's
  // right arrow ends on, skipping the newer past entry.
  await pressStartReview(page);
  await expect(peek).toHaveCount(0);
  await expect(review.getByTestId("review-peek-card")).toHaveCount(0);
  await expect(front).toContainText(activeFront);
  await expect(review).toBeVisible();
  // Restore the account-level pause default from the Review sidebar.
  await selectActivity(page, "Review");
  await setReviewPause(page, false);
});

test("Ctrl+L resumes a running set without pausing it", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckName = `Shortcut session ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const front = `Shortcut session card ${suffix}`;
  await createCard(request, deckId, front);
  const sessionId = await startSession(request, deckId);

  let pauseRequests = 0;
  await page.route("**/v1/sessions/*/pause", async (route) => {
    pauseRequests += 1;
    await route.continue();
  });

  await openDeckScope(page, deckName);
  await pressStartReview(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  const active = await getActiveSession(request);
  expect(active?.session.session_id).toBe(sessionId);
  expect(active?.session.status).toBe("active");
  expect(pauseRequests).toBe(0);
});

test("Ctrl+L does not resume a paused set", async ({ page, request }) => {
  const suffix = Date.now();
  const deckName = `Shortcut paused ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const front = `Shortcut paused card ${suffix}`;
  await createCard(request, deckId, front);
  const sessionId = await startSession(request, deckId);
  await pauseSession(request, sessionId);

  await openDeckScope(page, deckName);
  await pressStartReview(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await expect(review.getByTestId("review-scope")).toContainText(deckName);
  expect(await getActiveSession(request)).toBeNull();
  const paused = (await listSessions(request)).find(
    (session) => session.session_id === sessionId,
  );
  expect(paused?.status).toBe("paused");
});

test("Ctrl+L opens the empty state when the scope has nothing due", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckName = `Shortcut empty ${suffix}`;
  await createDeck(request, deckName);

  await openDeckScope(page, deckName);
  await pressStartReview(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByTestId("review-empty")).toContainText(
    `Nothing is due in ${deckName}`,
  );
});

test("Ctrl+L starts a Standard ad-hoc review for a tag scope", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const tag = `shortcut${suffix}`;
  const deckId = await createDeck(request, `Shortcut tag ${suffix}`);
  const front = `Shortcut tag card ${suffix}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back: "Answer" },
      tags: [tag],
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const sidebar = page.getByTestId("contextual-sidebar");
  const tagsHeader = sidebar.getByTestId("deck-section-tags");
  if ((await tagsHeader.getAttribute("aria-expanded")) !== "true") {
    await tagsHeader.click();
  }
  await sidebar.locator(`[data-tag-path="${tag}"]`).click();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading", { name: tag }),
  ).toBeVisible();

  await pressStartReview(page);

  const review = page.getByTestId("review-panel");
  await expect(review.getByTestId("review-adhoc-mode")).toContainText(
    "Ad-hoc review",
  );
  await expect(review.getByTestId("review-adhoc-mode")).toContainText(tag);
  await expect(review.getByText(front)).toBeVisible();
  expect(await getActiveSession(request)).toBeNull();
});

test("Ctrl+L starts a new round after the end screen", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const deckName = `Shortcut again ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, `Shortcut again card ${suffix}`);

  await openDeckScope(page, deckName);
  await pressStartReview(page);

  const review = page.getByTestId("review-panel");
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-complete")).toBeVisible();

  await pressStartReview(page);
  await expect(review.getByTestId("review-complete")).toHaveCount(0);
  await expect(review.getByTestId("review-empty")).toBeVisible();
});
