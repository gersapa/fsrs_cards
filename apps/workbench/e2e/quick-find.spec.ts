import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Locator, Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  cardHistory,
  createCard,
  createDeck,
  endAllSessions,
  startSession,
} from "./support/sessions";

async function openQuickFind(page: Page): Promise<Locator> {
  await page.keyboard.press("Control+f");
  const window = page.getByTestId("quick-find-window");
  await expect(window).toBeVisible();
  return window;
}

async function searchFor(
  window: Locator,
  text: string,
): Promise<void> {
  await window
    .getByLabel("Find cards", { exact: true })
    .fill(text);
  await expect(window.getByTestId("quick-find-result").first()).toBeVisible();
  await expect(window.getByTestId("quick-find-preview")).toContainText(text);
}

async function gradeVisibleCard(
  window: Locator,
  rating: "Again" | "Hard" | "Good" | "Easy" = "Good",
): Promise<void> {
  await window.getByTestId("quick-find-grade-button").click();
  await expect(window.getByTestId("quick-find-mode")).toBeVisible();
  await window.getByRole("button", { name: "Show answer" }).click();
  await window
    .getByTestId("quick-find-ratings")
    .getByRole("button", { name: rating })
    .click();
}

/** Cards created by one test are deleted after it so later tests start clean. */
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
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  return review;
}

/** The shared library's preset hides the timer by default. */
async function showReviewTimer(
  request: APIRequestContext,
): Promise<() => Promise<void>> {
  const presets = (await (await request.get(`/v1/presets`)).json()) as Array<{
    preset_id: string;
    version: number;
  }>;
  const preset = presets[0]!;
  const options = (await (
    await request.get(`/v1/presets/${preset.preset_id}/options`)
  ).json()) as { show_timer: boolean };
  const updated = await request.patch(
    `/v1/presets/${preset.preset_id}/options`,
    { data: { version: preset.version, show_timer: true } },
  );
  expect(updated.ok()).toBeTruthy();
  return async () => {
    const fresh = (await (await request.get(`/v1/presets`)).json()) as Array<{
      preset_id: string;
      version: number;
    }>;
    const current = fresh.find(
      (candidate) => candidate.preset_id === preset.preset_id,
    );
    if (!current) {
      return;
    }
    await request.patch(`/v1/presets/${preset.preset_id}/options`, {
      data: { version: current.version, show_timer: options.show_timer },
    });
  };
}

/** Which of the two cards the sessionless stream put on screen. */
async function liveCardText(
  review: Locator,
  first: string,
  second: string,
): Promise<string> {
  await expect(
    review.getByText(first, { exact: true }).or(
      review.getByText(second, { exact: true }),
    ),
  ).toBeVisible();
  if (await review.getByText(first, { exact: true }).isVisible()) {
    return first;
  }
  return second;
}

function timerValue(review: Locator): Promise<number> {
  return review
    .getByText(/Time: [\d.]+s/)
    .first()
    .textContent()
    .then((text) => Number((text ?? "").replace(/[^\d.]/g, "")));
}

test.afterEach(async ({ request }) => {
  await endAllSessions(request);
  for (const cardId of createdCards.splice(0)) {
    await request.delete(`/v1/cards/${cardId}`);
  }
});

test("previews a card, freezes the timer, and returns to the same card", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const restoreTimer = await showReviewTimer(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find preview ${suffix}`);
  const first = `QF preview A ${suffix}`;
  const second = `QF preview B ${suffix}`;
  await makeCard(request, deckId, first);
  await makeCard(request, deckId, second);

  try {
    const review = await openReview(page);
    const live = await liveCardText(review, first, second);
    const target = live === first ? second : first;

    const before = await timerValue(review);
    await page.waitForTimeout(1_100);
    const running = await timerValue(review);
    expect(running).toBeGreaterThan(before);

    const window = await openQuickFind(page);
    await searchFor(window, target);
    const frozen = await timerValue(review);
    await page.waitForTimeout(1_100);
    expect(await timerValue(review)).toBe(frozen);

    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);
    await expect(review.getByText(live, { exact: true })).toBeVisible();
    await page.waitForTimeout(1_100);
    expect(await timerValue(review)).toBeGreaterThan(frozen);
  } finally {
    await restoreTimer();
  }
});

test("a real grade joins the history and the Review trail", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find real ${suffix}`);
  const first = `QF real A ${suffix}`;
  const second = `QF real B ${suffix}`;
  const firstId = await makeCard(request, deckId, first);
  const secondId = await makeCard(request, deckId, second);

  const review = await openReview(page);
  const live = await liveCardText(review, first, second);
  const target = live === first ? second : first;
  const targetId = target === first ? firstId : secondId;

  const window = await openQuickFind(page);
  await searchFor(window, target);
  await window.getByTestId("quick-find-grade-button").click();
  await expect(window.getByTestId("quick-find-mode")).toHaveText(
    "Real review",
  );
  await window.getByRole("button", { name: "Show answer" }).click();
  await window
    .getByTestId("quick-find-ratings")
    .getByRole("button", { name: "Good" })
    .click();
  await expect(window.getByTestId("quick-find-notice")).toContainText(
    "Review logged.",
  );

  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await expect(review.getByText(live, { exact: true })).toBeVisible();
  await expect.poll(() => historyLength(request, targetId)).toBe(1);

  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await page.keyboard.press("ArrowLeft");
  const peek = review.getByTestId("review-peek");
  await expect(peek).toBeVisible();
  await expect(review.getByTestId("review-peek-card")).toContainText(target);
});

test("an active session grades as Cram and leaves the set running", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find cram ${suffix}`);
  const first = `QF cram A ${suffix}`;
  const second = `QF cram B ${suffix}`;
  const firstId = await makeCard(request, deckId, first);
  const secondId = await makeCard(request, deckId, second);
  await startSession(request, deckId);

  const review = await openReview(page);
  const live = await liveCardText(review, first, second);
  const target = live === first ? second : first;
  const targetId = target === first ? firstId : secondId;

  const window = await openQuickFind(page);
  await searchFor(window, target);
  await gradeVisibleCard(window);
  await expect(window.getByTestId("quick-find-mode")).toHaveText(
    "Cram (practice)",
  );
  await expect(window.getByTestId("quick-find-notice")).toContainText(
    "Scheduled.",
  );
  await expect.poll(() => historyLength(request, targetId)).toBe(1);

  await page.keyboard.press("Escape");
  const active = (await (await request.get("/v1/sessions/active")).json()) as {
    session?: { status: string };
  };
  expect(active.session?.status).toBe("active");
  await expect(review.getByText(live, { exact: true })).toBeVisible();
});

test("a daily-limit refusal falls back to Cram with the same attempt", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find limit ${suffix}`);
  const first = `QF limit A ${suffix}`;
  const second = `QF limit B ${suffix}`;
  const firstId = await makeCard(request, deckId, first);
  const secondId = await makeCard(request, deckId, second);

  const review = await openReview(page);
  const live = await liveCardText(review, first, second);
  const target = live === first ? second : first;
  const targetId = target === first ? firstId : secondId;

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
    const window = await openQuickFind(page);
    await searchFor(window, target);
    await gradeVisibleCard(window);
    await expect(window.getByTestId("quick-find-notice")).toContainText(
      "Daily limit reached",
    );
    await expect.poll(() => historyLength(request, targetId)).toBe(1);
  } finally {
    await page.unroute("**/v1/reviews");
  }
});

test("recognition multiple choice grades through a served presentation", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const liveDeckId = await createDeck(request, `Quick Find MC live ${suffix}`);
  const targetDeckId = await createDeck(request, `Quick Find MC target ${suffix}`);
  const live = `QF MC live ${suffix}`;
  await makeCard(request, liveDeckId, live);
  const prompt = `QF MC target ${suffix}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "multiple_choice",
      deck_id: targetDeckId,
      fields: {
        front: prompt,
        choice_1: "Correct choice",
        choice_2: "Wrong choice",
        correct: "a",
      },
    },
  });
  expect(created.ok()).toBeTruthy();
  const mcCardId = ((await created.json()) as {
    cards: Array<{ card_id: string }>;
  }).cards[0]!.card_id;
  createdCards.push(mcCardId);
  // The live session only owns the basic card, so the MC card is not on
  // screen and Ctrl+F may grade it.
  await startSession(request, liveDeckId);

  const review = await openReview(page);
  await expect(review.getByText(live, { exact: true })).toBeVisible();

  const window = await openQuickFind(page);
  await searchFor(window, prompt);
  await window.getByTestId("quick-find-grade-button").click();
  await expect(window.getByTestId("quick-find-mode")).toHaveText(
    "Cram (practice)",
  );
  await window
    .getByTestId("quick-find-preview")
    .getByText("Correct choice")
    .click();
  await window.getByRole("button", { name: "Show answer" }).click();
  await expect(window).toContainText("Correct");
  await window
    .getByTestId("quick-find-ratings")
    .getByRole("button", { name: "Good" })
    .click();
  await expect.poll(() => historyLength(request, mcCardId)).toBe(1);
});

test("Ctrl+F stays Browse's search shortcut", async ({ page, request }) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find browse ${suffix}`);
  await makeCard(request, deckId, `QF browse card ${suffix}`);

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await expect(search).toBeVisible();

  // Leave the search box so Browse's handler, not the input, sees the chord.
  await browse.locator("tbody tr").first().click();
  await page.keyboard.press("Control+f");
  await expect(search).toBeFocused();
  await expect(page.getByTestId("quick-find-window")).toHaveCount(0);
});

test("a modal dialog keeps Ctrl+F", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await page.keyboard.press("Control+Alt+N");
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Control+f");
  await expect(page.getByTestId("quick-find-window")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("suspended and buried cards preview but stay ungradeable", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `QF unavailable ${suffix}`);
  const front = `QF suspended card ${suffix}`;
  const cardId = await makeCard(request, deckId, front);

  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();

  // A suspended card is still readable; only its grade is blocked.
  expect((await request.post(`/v1/cards/${cardId}/suspend`)).ok()).toBeTruthy();
  let window = await openQuickFind(page);
  await searchFor(window, front);
  await expect(window.getByTestId("quick-find-preview")).toContainText(front);
  await window.getByTestId("quick-find-grade-button").click();
  await expect(window.getByTestId("quick-find-mode")).toHaveText("Unavailable");
  await expect(window.getByTestId("quick-find-error")).toContainText(
    "suspended",
  );
  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);

  // Burying is a scheduling state, not a search or preview filter.
  expect(
    (await request.delete(`/v1/cards/${cardId}/suspend`)).ok(),
  ).toBeTruthy();
  expect((await request.post(`/v1/cards/${cardId}/bury`)).ok()).toBeTruthy();
  window = await openQuickFind(page);
  await searchFor(window, front);
  await expect(window.getByTestId("quick-find-preview")).toContainText(front);
  await window.getByTestId("quick-find-grade-button").click();
  await expect(window.getByTestId("quick-find-mode")).toHaveText("Unavailable");
  await expect(window.getByTestId("quick-find-error")).toContainText("buried");

  // A deleted card is not searchable at all, so no stale result is offered.
  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  expect((await request.delete(`/v1/cards/${cardId}`)).ok()).toBeTruthy();
  window = await openQuickFind(page);
  const searched = page.waitForResponse(
    (response) =>
      response.url().includes("/v1/browser/cards") &&
      response.request().method() === "GET",
  );
  await window.getByLabel("Find cards", { exact: true }).fill(front);
  await searched;
  await expect(window.getByTestId("quick-find-result")).toHaveCount(0);
});

test("Ctrl+F in a note editor field opens Quick Find and returns focus", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill(`QF editor field ${Date.now()}`);
  await front.focus();

  // The chord belongs to Quick Find even while an editor field has focus.
  await page.keyboard.press("Control+f");
  const window = page.getByTestId("quick-find-window");
  await expect(window).toBeVisible();
  await expect(window.getByLabel("Find cards", { exact: true })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await expect(front).toBeFocused();
});

test("Ctrl+F in a detached Review pane stays in that window", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find popout ${suffix}`);
  const front = `QF popout card ${suffix}`;
  await makeCard(request, deckId, front);
  await startSession(request, deckId);

  const review = await openReview(page);
  await expect(review.getByText(front)).toBeVisible();
  await review.focus();

  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach pane to a window" }).click();
  const popup = await popupPromise;
  const detached = popup.getByTestId("review-panel");
  await expect(detached.getByText(front)).toBeVisible();
  await detached.focus();

  await popup.keyboard.press("Control+f");
  const window = popup.getByTestId("quick-find-window");
  await expect(window).toBeVisible();
  await expect(window.getByLabel("Find cards", { exact: true })).toBeFocused();
  await expect(page.getByTestId("quick-find-window")).toHaveCount(0);

  await popup.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await expect(detached).toBeFocused();
  await expect(detached.getByText(front)).toBeVisible();
});
