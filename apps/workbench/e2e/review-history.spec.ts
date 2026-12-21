import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Page } from "./fixtures/test";

import { openActivityPanel, openOverviewFromDecksMenu } from "./support/activity";
import { setReviewPause, showReviewControls } from "./support/review";
import { pressStartReview } from "./support/shortcuts";
import {
  createCard,
  createDeck,
  endAllSessions,
  raiseDailyLimits,
  startSession,
} from "./support/sessions";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

async function openReview(page: Page): Promise<ReturnType<Page["getByTestId"]>> {
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  return review;
}

async function openQuickFind(page: Page): Promise<ReturnType<Page["getByTestId"]>> {
  await page.keyboard.press("Control+f");
  const window = page.getByTestId("quick-find-window");
  await expect(window).toBeVisible();
  return window;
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

async function gradeLiveCard(review: ReturnType<Page["getByTestId"]>): Promise<void> {
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
}

/** Which of the two cards the stream put on screen. */
async function visibleCard(
  review: ReturnType<Page["getByTestId"]>,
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
  await page.keyboard.press("Control+ArrowLeft");
  const peek = review.getByTestId("review-peek");
  const peekCard = review.getByTestId("review-peek-card");
  await expect(peek).toBeVisible();
  await expect(peek).toContainText("past card");
  await expect(peekCard.getByTestId("review-peek")).toBeVisible();
  await expect(
    review.getByRole("button", { name: /Show review controls/ }),
  ).toHaveCount(0);
  await expect(
    review.getByTestId("review-peek-announcement"),
  ).toContainText("Past card 1 of 1");
  await expect(
    review.getByRole("group", { name: "Past card side" }),
  ).toHaveAttribute("title", "Space and Enter flips the card");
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

  // Alt+C copies the past card's whole question and answer, not the live one.
  await page.keyboard.press("Alt+c");
  await expect
    .poll(() =>
      page.evaluate(() =>
        navigator.clipboard
          .readText()
          .then((text) => text.replace(/\r\n/g, "\n")),
      ),
    )
    .toBe(`${shown}\n\nHistory answer`);
  await expect(page.getByTestId("status-hint")).toHaveText("Card copied");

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

  await page.keyboard.press("Control+ArrowRight");
  await expect(peek).toHaveCount(0);
  await expect(review.getByText(live!)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();

  // Escape is the innermost layer: it also returns to the live card.
  await page.keyboard.press("Control+ArrowLeft");
  await expect(peek).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("E edits the note of the past card on screen, not the live card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `History edit deck ${suffix}`);
  const first = `History edit A ${suffix}`;
  const second = `History edit B ${suffix}`;
  const firstId = await createCard(request, deckId, first);
  const secondId = await createCard(request, deckId, second);
  await startSession(request, deckId);
  const [shown, live] = await sessionOrder(request, {
    [firstId]: first,
    [secondId]: second,
  });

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
  await page.keyboard.press("Control+ArrowLeft");
  await expect(review.getByTestId("review-peek")).toBeVisible();
  await page.keyboard.press("e");

  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  const field = notes.getByRole("textbox", { name: "front" });
  await expect
    .poll(async () =>
      field.evaluate(
        (element) =>
          (element as HTMLInputElement).value ?? element.textContent ?? "",
      ),
    )
    .toContain(shown!);

  // Edit the past card's front, save, and close. Review returns to the same
  // past-card comparison and shows the saved content, not the old snapshot.
  const edited = `Edited past front ${suffix}`;
  await field.fill(edited);
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      /\/v1\/notes\/[^/]+$/.test(new URL(response.url()).pathname) &&
      response.ok(),
  );
  await page.keyboard.press("Control+s");
  await saved;
  await expect(notes.getByRole("button", { name: "Delete note" })).toBeVisible();
  await page.keyboard.press("Control+w");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  const returned = page.getByTestId("review-panel");
  await expect(returned.getByTestId("review-peek")).toBeVisible();
  await returned.getByTestId("review-peek-side-front").click();
  await expect(returned.getByText(edited, { exact: true })).toBeVisible();
  await expect(returned.getByText(shown!, { exact: true })).toHaveCount(0);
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
  await page.keyboard.press("Control+ArrowLeft");
  await expect(review.getByTestId("review-peek")).toBeVisible();

  // The shortcuts act on the past card's tools; S has no past-card surface.
  await page.keyboard.press("s");
  await expect(
    page.getByRole("dialog", { name: "Card info" }),
  ).toHaveCount(0);
  await expect(review.getByTestId("review-peek")).toBeVisible();

  // The peek FlagButton ignores cycle requests until its card reads finish.
  await expect(review.getByTestId("flag-button")).toBeEnabled();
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
    review.getByTestId("review-card-meta").getByText(/Vital/),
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
    menu.getByRole("button", { name: /^Undo grade/ }),
  ).toBeEnabled();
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

test("Ctrl+ArrowLeft walks older graded cards and Ctrl+ArrowRight returns to live", async ({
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
  const announcement = review.getByTestId("review-peek-announcement");
  await settleReviewFrame(page);
  await page.keyboard.press("ArrowLeft");
  await expect(peek).toHaveCount(0);
  await page.keyboard.press("Control+ArrowLeft");
  await expect(announcement).toContainText("Past card 2 of 2");
  await page.keyboard.press("Space");
  await expect(
    review.getByTestId("review-peek-card").getByText(middle!),
  ).toBeVisible();

  await page.keyboard.press("Control+ArrowLeft");
  await expect(announcement).toContainText("Past card 1 of 2");
  await expect(
    review.getByTestId("review-peek-card").getByText(oldest!),
  ).toBeVisible();

  // The oldest entry clamps; the live card is still one step to the right.
  await page.keyboard.press("Control+ArrowLeft");
  await expect(announcement).toContainText("Past card 1 of 2");

  await page.keyboard.press("Control+ArrowRight");
  await expect(announcement).toContainText("Past card 2 of 2");
  await expect(
    review.getByTestId("review-peek-card").getByText(middle!),
  ).toBeVisible();

  await page.keyboard.press("Control+ArrowRight");
  await expect(peek).toHaveCount(0);
  await expect(review.getByText(newest!)).toBeVisible();
  await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();
});

test("a Quick Find Cram guest joins the past-card trail and returns to the live card", async ({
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
  // The pause keeps the guest batch open after its grade, so End batch joins
  // the pending entry to the trail exactly as a normal finish would.
  await setReviewPause(page, true);
  const review = await openReview(page);
  await expect(review.getByText(live!)).toBeVisible();

  // Quick Find hands the selected card to the pane as a Cram guest batch.
  const window = await openQuickFind(page);
  await window.getByLabel("Find cards", { exact: true }).fill(target!);
  await expect(window.getByTestId("quick-find-result").first()).toBeVisible();
  await expect(window.getByTestId("quick-find-preview")).toContainText(target!);
  await window.getByLabel(`Select ${target}`).check();
  const row = window
    .getByTestId("quick-find-result")
    .filter({ hasText: target! });
  await row.click({ button: "right" });
  await page
    .getByTestId("quick-find-row-menu")
    .getByRole("menuitem", { name: "Review selected as Cram" })
    .click();
  await expect(window.getByTestId("quick-find-preflight-mode")).toHaveText(
    "Cram",
  );
  await expect(
    window.getByTestId("quick-find-preflight-eligible"),
  ).toHaveText("1 eligible");
  await window.getByTestId("quick-find-review-eligible").click();

  await expect(window).toHaveCount(0);
  await showReviewControls(review);
  await expect(review.getByTestId("review-guest-banner")).toContainText(
    "Cram",
  );
  await expect(review.getByText(target!, { exact: true })).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect.poll(() => historyLength(request, targetId)).toBe(1);

  await showReviewControls(review);
  await review.getByTestId("review-guest-end").click();
  await expect(review.getByTestId("review-guest-banner")).toHaveCount(0);
  await expect(review.getByText(live!)).toBeVisible();

  // The guest grade is one step left of the live card, like any other.
  await settleReviewFrame(page);
  const peek = review.getByTestId("review-peek");
  await page.keyboard.press("Control+ArrowLeft");
  await expect(
    review.getByTestId("review-peek-announcement"),
  ).toContainText("Past card 1 of 1");
  await expect(
    review.getByTestId("review-peek-card").getByText(target!),
  ).toBeVisible();
  await expect(peek).toContainText("past card");

  await page.keyboard.press("Control+ArrowRight");
  await expect(peek).toHaveCount(0);
  await expect(review.getByText(live!)).toBeVisible();
});

test("the trail survives a deck switch and layout reset, and the arrows walk it", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckA = `Trail deck A ${suffix}`;
  const deckAId = await createDeck(request, deckA);
  const a1 = `Trail A one ${suffix}`;
  const a2 = `Trail A two ${suffix}`;
  await createCard(request, deckAId, a1);
  await createCard(request, deckAId, a2);
  const deckB = `Trail deck B ${suffix}`;
  const deckBId = await createDeck(request, deckB);
  const b1 = `Trail B one ${suffix}`;
  const b2 = `Trail B two ${suffix}`;
  await createCard(request, deckBId, b1);
  await createCard(request, deckBId, b2);

  await page.goto("/");
  await setReviewPause(page, false);
  await openDeckStream(page, deckA);
  const review = page.getByTestId("review-panel");
  const shownA = await visibleCard(review, a1, a2);
  await gradeLiveCard(review);
  const remainingA = shownA === a1 ? a2 : a1;
  await expect(review.getByText(remainingA, { exact: true })).toBeVisible();
  await expect(review.getByTestId("review-history-footer")).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Older graded card" }),
  ).toBeEnabled();

  // A new deck scope must not reset the app-session trail.
  await openDeckStream(page, deckB);
  await expect(review.getByTestId("review-history-footer")).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Older graded card" }),
  ).toBeEnabled();
  const shownB = await visibleCard(review, b1, b2);
  await gradeLiveCard(review);
  const remainingB = shownB === b1 ? b2 : b1;
  await expect(review.getByText(remainingB, { exact: true })).toBeVisible();
  await expect(review.getByTestId("review-history-footer")).toBeVisible();

  // A layout reset keeps the same in-memory trail.
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Reset layout" })
    .click();
  await expect(page.getByTestId("welcome-panel")).toHaveCount(1);
  await openDeckStream(page, deckB);
  await expect(review.getByText(remainingB, { exact: true })).toBeVisible();
  await expect(review.getByTestId("review-history-footer")).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Older graded card" }),
  ).toBeEnabled();

  // The arrows walk the trail: the newest past card first, oldest last.
  const peek = review.getByTestId("review-peek");
  const announcement = review.getByTestId("review-peek-announcement");
  await review.getByRole("button", { name: "Older graded card" }).click();
  await expect(announcement).toContainText("Past card 2 of 2");
  await expect(
    review.getByTestId("review-peek-card").getByText(shownB),
  ).toBeVisible();

  await review.getByRole("button", { name: "Older graded card" }).click();
  await expect(announcement).toContainText("Past card 1 of 2");
  await expect(
    review.getByTestId("review-peek-card").getByText(shownA),
  ).toBeVisible();

  await review
    .getByRole("button", { name: /Newer graded card/ })
    .click();
  await expect(announcement).toContainText("Past card 2 of 2");

  // One more step right returns to the live card.
  await review
    .getByRole("button", { name: /Newer graded card/ })
    .click();
  await expect(peek).toHaveCount(0);
  await expect(review.getByText(remainingB, { exact: true })).toBeVisible();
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

test("history floats above the Review pane, moves, and Escape closes it first", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `History float deck ${suffix}`);
  const front = `History float ${suffix}`;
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

  const reviewBox = await reviewPanel.boundingBox();
  const dialogBox = await dialog.boundingBox();
  expect(reviewBox).not.toBeNull();
  expect(dialogBox).not.toBeNull();
  // The bottom border sits 20px above the Review pane's lower border.
  expect(
    Math.abs(
      reviewBox!.y +
        reviewBox!.height -
        (dialogBox!.y + dialogBox!.height) -
        20,
    ),
  ).toBeLessThanOrEqual(2);
  // Centred on the pane unless the window is wider than the pane and the
  // viewport edge wins; the floating-window margin then holds the right edge.
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  const centeredX =
    reviewBox!.x + reviewBox!.width / 2 - dialogBox!.width / 2;
  const expectedX = Math.max(
    8,
    Math.min(centeredX, viewport!.width - dialogBox!.width - 8),
  );
  expect(Math.abs(dialogBox!.x - expectedX)).toBeLessThanOrEqual(2);

  // Drag the floating title bar; the window follows and stays on screen.
  const title = dialog.getByText("Review history", { exact: true });
  const titleBox = await title.boundingBox();
  expect(titleBox).not.toBeNull();
  await page.mouse.move(
    titleBox!.x + titleBox!.width / 2,
    titleBox!.y + titleBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(titleBox!.x - 80, titleBox!.y - 40, { steps: 6 });
  await page.mouse.up();
  const movedBox = await dialog.boundingBox();
  expect(movedBox).not.toBeNull();
  expect(movedBox!.x).toBeLessThan(dialogBox!.x - 20);

  // Focus returns to the card behind; Escape still closes the top floating
  // window instead of abandoning the card.
  await reviewPanel.getByTestId("review-next").focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(reviewPanel.getByTestId("review-next")).toBeVisible();
});

test("an open history window follows the graded and displayed card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `History follow deck ${suffix}`);
  const first = `History follow A ${suffix}`;
  const second = `History follow B ${suffix}`;
  const firstId = await createCard(request, deckId, first);
  const secondId = await createCard(request, deckId, second);
  await startSession(request, deckId);
  const [shown, live] = await sessionOrder(request, {
    [firstId]: first,
    [secondId]: second,
  });

  await page.goto("/");
  await setReviewPause(page, true);
  const reviewPanel = await openReview(page);
  await expect(reviewPanel.getByText(shown!)).toBeVisible();
  await settleReviewFrame(page);

  await page.keyboard.press("Alt+h");
  const dialog = page.getByRole("dialog", { name: "Review history" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(shown!);

  // Grade without closing the window: the just-written repetition appears in
  // the open history while the Next-card pause keeps the card on screen.
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  await expect(reviewPanel.getByTestId("review-next")).toBeVisible();
  await expect(dialog.getByText("Good", { exact: true })).toBeVisible();
  await expect(dialog).toContainText(shown!);

  // Next advances the Review pane; the window switches to the live card.
  await reviewPanel
    .getByTestId("review-next")
    .evaluate((element) => (element as HTMLElement).click());
  await expect(reviewPanel.getByText(live!)).toBeVisible();
  await expect(dialog).toContainText(live!);
  await expect(dialog).not.toContainText(shown!);

  // A peeked past card is followed too, and returning restores the live card.
  await settleReviewFrame(page);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await page.keyboard.press("Control+ArrowLeft");
  await expect(reviewPanel.getByTestId("review-peek")).toBeVisible();
  await expect(dialog).toContainText(shown!);
  await page.keyboard.press("Control+ArrowRight");
  await expect(reviewPanel.getByTestId("review-peek")).toHaveCount(0);
  await expect(dialog).toContainText(live!);
});

test("the forgetting curve starts collapsed and explains its points", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Curve deck ${suffix}`);
  const front = `Curve card ${suffix}`;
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

  const disclosure = dialog.getByTestId("review-history-curve-disclosure");
  const panel = dialog.getByTestId("review-history-curve");
  const toggle = dialog.getByTestId("review-history-curve-toggle");
  await expect(disclosure).toBeVisible();
  await expect(panel).toBeHidden();

  await toggle.click();
  await expect(panel).toBeVisible();
  const chart = dialog.getByRole("img", { name: /Forgetting curve/ });
  await expect(chart).toBeVisible();
  await expect(panel).toContainText("First week since the first review");

  await dialog.getByTestId("review-history-curve-mode-last").click();
  await expect(panel).toContainText("Last week ending now");
  await dialog.getByTestId("review-history-curve-range-month").click();
  await expect(panel).toContainText("Last month ending now");

  await chart.hover();
  const tooltip = dialog.getByTestId("review-history-curve-tooltip");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Retrievability");
  await expect(tooltip).toContainText("Stability");
  await expect(tooltip).toContainText("Difficulty");

  const viewport = await page.evaluate(() => window.innerHeight);
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeLessThanOrEqual(viewport * 0.85 + 1);

  // The profile remembers the last choice: an opened curve reopens open.
  await dialog.getByRole("button", { name: "Close review history" }).click();
  await expect(dialog).toBeHidden();
  await page.keyboard.press("Alt+h");
  const reopened = page.getByRole("dialog", { name: "Review history" });
  await expect(reopened).toBeVisible();
  await expect(reopened.getByTestId("review-history-curve")).toBeVisible();

  // Collapsing is remembered too, across another close and reopen.
  await reopened.getByTestId("review-history-curve-toggle").click();
  await expect(reopened.getByTestId("review-history-curve")).toBeHidden();
  await reopened.getByRole("button", { name: "Close review history" }).click();
  await expect(reopened).toBeHidden();
  await page.keyboard.press("Alt+h");
  const again = page.getByRole("dialog", { name: "Review history" });
  await expect(again).toBeVisible();
  await expect(again.getByTestId("review-history-curve")).toBeHidden();
});
