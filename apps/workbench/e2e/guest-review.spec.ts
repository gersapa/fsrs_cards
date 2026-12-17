import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Locator, Page } from "./fixtures/test";

import { openActivityPanel, openOverviewFromDecksMenu } from "./support/activity";
import { setReviewPause, showReviewControls } from "./support/review";
import { pressStartReview } from "./support/shortcuts";
import {
  cardHistory,
  createCard,
  createDeck,
  endAllSessions,
  startSession,
} from "./support/sessions";

const createdCards: string[] = [];

async function makeCard(
  request: APIRequestContext,
  deckId: string,
  front: string,
): Promise<string> {
  const cardId = await createCard(request, deckId, front);
  createdCards.push(cardId);
  return cardId;
}

async function historyLength(
  request: APIRequestContext,
  cardId: string,
): Promise<number> {
  return (await cardHistory(request, cardId)).length;
}

async function openReview(page: Page): Promise<Locator> {
  await page.goto("/");
  // A guest batch assumes the default no-pause surface; the setting is shared.
  await setReviewPause(page, false);
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  return review;
}

async function openQuickFind(page: Page): Promise<Locator> {
  await page.keyboard.press("Control+f");
  const window = page.getByTestId("quick-find-window");
  await expect(window).toBeVisible();
  return window;
}

async function searchFor(window: Locator, text: string): Promise<void> {
  await window.getByLabel("Find cards", { exact: true }).fill(text);
  await expect(window.getByTestId("quick-find-result").first()).toBeVisible();
  await expect(window.getByTestId("quick-find-preview")).toContainText(text);
}

async function selectCard(window: Locator, front: string): Promise<void> {
  await window.getByLabel(`Select ${front}`).check();
}

async function reviewSelectedAs(
  page: Page,
  window: Locator,
  row: Locator,
  mode: "Standard" | "Forced" | "Cram",
): Promise<void> {
  await row.click({ button: "right" });
  const menu = page.getByTestId("quick-find-row-menu");
  await expect(menu).toBeVisible();
  await menu
    .getByRole("menuitem", { name: `Review selected as ${mode}` })
    .click();
  await expect(window.getByTestId("quick-find-preflight")).toBeVisible();
}

async function gradeGuest(review: Locator): Promise<void> {
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
}

/** The shared library's preset hides the timer by default. */
async function showReviewTimer(
  request: APIRequestContext,
): Promise<() => Promise<void>> {
  const presets = (await (await request.get(`/v1/presets`)).json()) as Array<{
    preset_id: string;
  }>;
  const preset = presets[0]!;
  const options = (await (
    await request.get(`/v1/presets/${preset.preset_id}/options`)
  ).json()) as { show_timer: boolean; version: number };
  const updated = await request.patch(
    `/v1/presets/${preset.preset_id}/options`,
    { data: { version: options.version, show_timer: true } },
  );
  expect(updated.ok()).toBeTruthy();
  return async () => {
    const fresh = (await (
      await request.get(`/v1/presets/${preset.preset_id}/options`)
    ).json()) as { version: number };
    await request.patch(`/v1/presets/${preset.preset_id}/options`, {
      data: { version: fresh.version, show_timer: options.show_timer },
    });
  };
}

async function liveCardText(
  review: Locator,
  first: string,
  second: string,
): Promise<string> {
  await expect(
    review
      .getByText(first, { exact: true })
      .or(review.getByText(second, { exact: true })),
  ).toBeVisible();
  return (await review.getByText(first, { exact: true }).isVisible())
    ? first
    : second;
}

function timerValue(review: Locator): Promise<number> {
  return review
    .getByText(/Time: [\d.]+s/)
    .first()
    .textContent()
    .then((text) => Number((text ?? "").replace(/[^\d.]/g, "")));
}

/** Pick a deck in the Decks sidebar and start its stream without a session. */
async function openDeckStream(page: Page, deckName: string): Promise<void> {
  await openOverviewFromDecksMenu(page);
  const sidebar = page.getByTestId("contextual-sidebar");
  const row = sidebar.locator(`[data-deck-name="${deckName}"]`);
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row
    .getByRole("button", { name: deckName, exact: true })
    .click();
  await expect(
    page
      .getByTestId("overview-summary")
      .getByRole("heading", { name: deckName }),
  ).toBeVisible({ timeout: 15_000 });
  await pressStartReview(page);
}

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
  for (const cardId of createdCards.splice(0)) {
    await request.delete(`/v1/cards/${cardId}`);
  }
});

test("a guest batch returns to the exact live card with its clock frozen", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const restoreTimer = await showReviewTimer(request);
  const suffix = Date.now();
  const liveDeckId = await createDeck(request, `Guest return ${suffix}`);
  const first = `Guest return A ${suffix}`;
  const second = `Guest return B ${suffix}`;
  await makeCard(request, liveDeckId, first);
  await makeCard(request, liveDeckId, second);
  await startSession(request, liveDeckId);

  // Created after the session starts, so the guest deck is outside its queue.
  const guestDeckId = await createDeck(request, `Guest return extra ${suffix}`);
  const third = `Guest return C ${suffix}`;
  const fourth = `Guest return D ${suffix}`;
  await makeCard(request, guestDeckId, third);
  await makeCard(request, guestDeckId, fourth);

  try {
    const review = await openReview(page);
    const live = await liveCardText(review, first, second);
    const before = await timerValue(review);

    const window = await openQuickFind(page);
    await searchFor(window, third);
    await selectCard(window, third);
    await searchFor(window, fourth);
    await selectCard(window, fourth);
    await expect(window.getByTestId("quick-find-selection-count")).toHaveText(
      "2 selected",
    );
    await reviewSelectedAs(
      page,
      window,
      window.getByTestId("quick-find-result").filter({ hasText: fourth }),
      "Cram",
    );
    await expect(window.getByTestId("quick-find-preflight-mode")).toHaveText(
      "Cram",
    );
    await expect(
      window.getByTestId("quick-find-preflight-eligible"),
    ).toHaveText("2 eligible");
    await window.getByTestId("quick-find-review-eligible").click();

    await expect(window).toHaveCount(0);
    const banner = review.getByTestId("review-guest-banner");
    await showReviewControls(review);
    await expect(banner).toContainText("Guest review");
    await expect(banner).toContainText("Cram");
    await expect(banner).toContainText("Card 1 of 2");
    await expect(
      review
        .getByText(third, { exact: true })
        .or(review.getByText(fourth, { exact: true })),
    ).toBeVisible();

    await gradeGuest(review);
    await showReviewControls(review);
    await expect(banner).toContainText("Card 2 of 2");

    // Time spent in the guest layer must not advance the held live clock.
    await page.waitForTimeout(1_500);
    await review.getByTestId("review-guest-end").click();
    await expect(banner).toHaveCount(0);
    await expect(review.getByText(live, { exact: true })).toBeVisible();

    const after = await timerValue(review);
    expect(after).toBeGreaterThan(0.05);
    expect(after).toBeGreaterThanOrEqual(before - 0.3);
    expect(after).toBeLessThan(before + 1.2);

    // The live queue still owns its remaining card.
    const remaining = live === first ? second : first;
    await gradeGuest(review);
    await expect(review.getByText(remaining, { exact: true })).toBeVisible();
  } finally {
    await restoreTimer();
  }
});

test("editing a guest card keeps the batch position and the guest card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const liveDeckId = await createDeck(request, `Guest edit live ${suffix}`);
  await makeCard(request, liveDeckId, `Guest edit live card ${suffix}`);
  await startSession(request, liveDeckId);

  const guestDeckId = await createDeck(request, `Guest edit extra ${suffix}`);
  const first = `Guest edit A ${suffix}`;
  const second = `Guest edit B ${suffix}`;
  await makeCard(request, guestDeckId, first);
  await makeCard(request, guestDeckId, second);

  const review = await openReview(page);
  const window = await openQuickFind(page);
  await searchFor(window, first);
  await selectCard(window, first);
  await searchFor(window, second);
  await selectCard(window, second);
  await reviewSelectedAs(
    page,
    window,
    window.getByTestId("quick-find-result").filter({ hasText: second }),
    "Cram",
  );
  await window.getByTestId("quick-find-review-eligible").click();

  const banner = review.getByTestId("review-guest-banner");
  await showReviewControls(review);
  await expect(banner).toContainText("Card 1 of 2");
  const shown = (await review.getByText(first, { exact: true }).isVisible())
    ? first
    : second;
  await expect(review.getByText(shown, { exact: true })).toBeVisible();

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes
    .getByRole("textbox", { name: /back/i })
    .fill(`Edited guest answer ${suffix}`);
  await page.keyboard.press("Control+s");
  await expect(
    notes.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Control+w");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // The round trip must not drop the guest layer or move the batch cursor.
  await showReviewControls(review);
  await expect(review.getByTestId("review-guest-banner")).toContainText(
    "Card 1 of 2",
  );
  await expect(review.getByText(shown, { exact: true })).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(
    review.getByText(`Edited guest answer ${suffix}`, { exact: true }),
  ).toBeVisible();
});

test("undoing a guest grade removes its log, trail entry, and batch position", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Guest undo ${suffix}`);
  const first = `Guest undo A ${suffix}`;
  const second = `Guest undo B ${suffix}`;
  const firstId = await makeCard(request, deckId, first);
  const secondId = await makeCard(request, deckId, second);
  const idByFront = new Map([
    [first, firstId],
    [second, secondId],
  ]);
  // Hold the Review pane on an unrelated live card so neither selection card
  // is skipped as the live card.
  const liveDeckId = await createDeck(request, `Guest undo live ${suffix}`);
  await makeCard(request, liveDeckId, `Guest undo live card ${suffix}`);
  await startSession(request, liveDeckId);

  const review = await openReview(page);
  const window = await openQuickFind(page);
  await searchFor(window, first);
  await selectCard(window, first);
  await searchFor(window, second);
  await selectCard(window, second);
  await reviewSelectedAs(
    page,
    window,
    window.getByTestId("quick-find-result").filter({ hasText: second }),
    "Cram",
  );
  await window.getByTestId("quick-find-review-eligible").click();

  const banner = review.getByTestId("review-guest-banner");
  await showReviewControls(review);
  await expect(banner).toContainText("Card 1 of 2");
  const guestFront = (await review.getByText(first, { exact: true }).isVisible())
    ? first
    : second;
  const guestId = idByFront.get(guestFront)!;

  await gradeGuest(review);
  await showReviewControls(review);
  await expect(banner).toContainText("Card 2 of 2");
  await expect.poll(() => historyLength(request, guestId)).toBe(1);
  await expect(review.getByTestId("review-history-open")).toBeVisible();

  await review.getByTestId("card-actions-trigger").click();
  const actions = page.getByRole("dialog", { name: "Card actions" });
  await expect(actions).toBeVisible();
  const undo = actions.getByRole("button", { name: /Undo grade/ });
  await expect(undo).toBeEnabled();
  await undo.click();

  await expect.poll(() => historyLength(request, guestId)).toBe(0);
  await expect(review.getByTestId("review-history-open")).toHaveCount(0);
  // The reverted card returns to its batch position without duplicating it.
  await showReviewControls(review);
  await expect(banner).toContainText("Card 1 of 2");
  await expect(review.getByText(guestFront, { exact: true })).toBeVisible();
});

test("the trail survives an ad-hoc switch and the jump list returns live", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const streamDeck = `Guest trail ${suffix}`;
  const streamDeckId = await createDeck(request, streamDeck);
  const first = `Guest trail A ${suffix}`;
  const second = `Guest trail B ${suffix}`;
  await makeCard(request, streamDeckId, first);
  await makeCard(request, streamDeckId, second);

  const adHocDeck = `Guest trail ad hoc ${suffix}`;
  const adHocDeckId = await createDeck(request, adHocDeck);
  const adHoc = `Guest trail ad hoc card ${suffix}`;
  await makeCard(request, adHocDeckId, adHoc);

  await page.goto("/");
  await setReviewPause(page, false);
  await openDeckStream(page, streamDeck);
  const review = page.getByTestId("review-panel");
  const shown = await liveCardText(review, first, second);
  const remaining = shown === first ? second : first;
  await gradeGuest(review);
  await expect(review.getByText(remaining, { exact: true })).toBeVisible();
  await expect(review.getByTestId("review-history-open")).toContainText(
    "1 earlier",
  );

  // Start an ad-hoc review of another card from Browse, in the same app run.
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`deck:${adHocDeck}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(1);
  const row = browse.locator("tbody tr").first();
  await row.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Card actions" });
  await menu.getByRole("menuitem", { name: "Review" }).click();
  await menu.getByRole("menuitem", { name: "Standard" }).click();
  await showReviewControls(review);
  await expect(review.getByTestId("review-adhoc-mode")).toContainText(
    "Ad-hoc review",
  );
  await expect(review.getByText(adHoc, { exact: true })).toBeVisible();

  // The counter did not reset; the newest row carries the stream mode.
  await expect(review.getByTestId("review-history-open")).toContainText(
    "1 earlier",
  );
  await review.getByTestId("review-history-open").click();
  const trail = page.getByTestId("review-trail-menu");
  await expect(trail).toBeVisible();
  const rows = trail.getByTestId("review-trail-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(shown);
  await expect(rows.first()).toContainText("Standard");

  await rows.first().click();
  const peek = review.getByTestId("review-peek");
  await expect(peek).toBeVisible();
  await expect(peek).toContainText("past card");

  await review.getByTestId("review-history-open").click();
  await expect(trail).toBeVisible();
  await trail.getByTestId("review-trail-current").click();
  await expect(peek).toHaveCount(0);
  await expect(review.getByText(adHoc, { exact: true })).toBeVisible();
});

test("a Standard daily-limit refusal offers Continue as Forced", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Guest limit ${suffix}`);
  const prefix = `Guest limit ${suffix}`;
  const first = `${prefix} A`;
  const second = `${prefix} B`;
  const firstId = await makeCard(request, deckId, first);
  const secondId = await makeCard(request, deckId, second);
  // An unrelated live card keeps the pane's stream from serving the selection.
  const liveDeckId = await createDeck(request, `Guest limit live ${suffix}`);
  await makeCard(request, liveDeckId, `Allowance anchor ${suffix}`);
  await startSession(request, liveDeckId);

  const review = await openReview(page);
  const window = await openQuickFind(page);
  await searchFor(window, prefix);
  await selectCard(window, first);
  await selectCard(window, second);
  await window.getByTestId("quick-find-review").click();
  await expect(
    window.getByTestId("quick-find-preflight-eligible"),
  ).toHaveText("2 eligible");
  await window.getByTestId("quick-find-review-eligible").click();
  await expect(window).toHaveCount(0);
  await showReviewControls(review);
  await expect(review.getByTestId("review-guest-banner")).toContainText(
    "Card 1 of 2",
  );

  // Simulate the mid-batch allowance refusal deterministically; the retry is
  // a real request with bypass_limits.
  let refused = false;
  await page.route("**/v1/reviews", async (route) => {
    if (route.request().method() === "POST" && !refused) {
      refused = true;
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "daily_limit_exceeded",
            message: "Daily limit reached.",
          },
        }),
      });
      return;
    }
    await route.continue();
  });

  try {
    await gradeGuest(review);
    const limit = review.getByTestId("review-guest-limit");
    await expect(limit).toContainText("Continue as Forced");
    await review.getByTestId("review-guest-limit-continue").click();
    await expect(limit).toHaveCount(0);
    await showReviewControls(review);
    await expect(review.getByTestId("review-guest-banner")).toContainText(
      "Card 2 of 2",
    );

    await gradeGuest(review);
    await expect(review.getByTestId("review-guest-banner")).toHaveCount(0);
    await expect.poll(() => historyLength(request, firstId)).toBe(1);
    await expect.poll(() => historyLength(request, secondId)).toBe(1);
  } finally {
    await page.unroute("**/v1/reviews");
  }
});
