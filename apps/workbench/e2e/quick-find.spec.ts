import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Locator, Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { runCommand } from "./support/commands";
import { setReviewPause, showReviewControls } from "./support/review";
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

async function searchFor(window: Locator, text: string): Promise<void> {
  await window.getByLabel("Find cards", { exact: true }).fill(text);
  await expect(window.getByTestId("quick-find-result").first()).toBeVisible();
  await expect(window.getByTestId("quick-find-preview")).toContainText(text);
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
  // Guest review assumes the default no-pause surface; the setting is shared.
  await setReviewPause(page, false);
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

/** Patch the shared preset's new-card allowance; restore in a finally block. */
async function setNewPerDay(
  request: APIRequestContext,
  limit: number,
): Promise<() => Promise<void>> {
  const presets = (await (await request.get(`/v1/presets`)).json()) as Array<{
    preset_id: string;
    version: number;
    new_per_day: number;
  }>;
  const preset = presets[0]!;
  const updated = await request.patch(`/v1/presets/${preset.preset_id}`, {
    data: { version: preset.version, new_per_day: limit },
  });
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
    await request.patch(`/v1/presets/${preset.preset_id}`, {
      data: { version: current.version, new_per_day: preset.new_per_day },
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
    review
      .getByText(first, { exact: true })
      .or(review.getByText(second, { exact: true })),
  ).toBeVisible();
  if (await review.getByText(first, { exact: true }).isVisible()) {
    return first;
  }
  return second;
}

function timerValue(review: Locator): Promise<number> {
  return review
    .getByText(/^\d+\.\d+s$/)
    .first()
    .textContent()
    .then((text) => Number((text ?? "").replace(/[^\d.]/g, "")));
}

async function gradeGuest(review: Locator): Promise<void> {
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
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

test("the row menu opens the Preview window and Edit card opens the editor", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find menu ${suffix}`);
  const front = `QF menu card ${suffix}`;
  await makeCard(request, deckId, front);

  const review = await openReview(page);
  await expect(review.getByText(front)).toBeVisible();
  const window = await openQuickFind(page);
  await searchFor(window, front);
  await window.getByLabel(`Select ${front}`).check();
  await window.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    window.getByRole("button", { name: "Back", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");

  const row = window
    .getByTestId("quick-find-result")
    .filter({ hasText: front });
  await row.click({ button: "right" });
  const menu = page.getByTestId("quick-find-row-menu");
  await expect(
    menu.getByRole("menuitem", { name: "Edit card" }),
  ).toBeVisible();
  await menu.getByRole("menuitem", { name: "Preview" }).click();

  const preview = page.getByTestId("preview-window");
  await expect(preview).toBeVisible();
  await expect(
    preview.getByRole("button", { name: "Card actions" }),
  ).toHaveCount(0);
  const sheet = preview.getByTestId("preview-card-sheet");
  await expect(sheet).toContainText(front);
  await preview.getByRole("button", { name: "Show answer" }).click();
  await expect(sheet).toContainText("History answer");
  // A rating only resets the preview; Quick Find is still open underneath.
  await preview.getByRole("button", { name: "Good" }).click();
  await expect(
    preview.getByRole("button", { name: "Show answer" }),
  ).toBeVisible();
  await preview.getByRole("button", { name: "Close preview" }).click();
  await expect(preview).toHaveCount(0);
  await expect(window).toBeVisible();

  await row.click({ button: "right" });
  await page
    .getByTestId("quick-find-row-menu")
    .getByRole("menuitem", { name: "Edit card" })
    .click();
  await expect(window).toHaveCount(0);
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expect(notes.getByRole("textbox", { name: /front/i })).toContainText(
    front,
  );

  // Closing the editor returns to Quick Find with its search, selection, and
  // preview face intact.
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(notes).toHaveCount(0);
  const restored = page.getByTestId("quick-find-window");
  await expect(restored).toBeVisible();
  await expect(restored.getByLabel("Find cards", { exact: true })).toHaveValue(
    front,
  );
  await expect(restored.getByTestId("quick-find-selection-count")).toHaveText(
    "1 selected",
  );
  await expect(restored.getByTestId("quick-find-preview")).toContainText(
    front,
  );
  await expect(
    restored.getByRole("button", { name: "Back", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("the row menu deletes a card and refreshes Quick Find", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find delete ${suffix}`);
  const front = `QF delete card ${suffix}`;
  const cardId = await makeCard(request, deckId, front);

  const review = await openReview(page);
  await expect(review.getByText(front)).toBeVisible();
  const window = await openQuickFind(page);
  await searchFor(window, front);

  const row = window
    .getByTestId("quick-find-result")
    .filter({ hasText: front });
  await row.click({ button: "right" });
  const menu = page.getByTestId("quick-find-row-menu");
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("Delete this card?");
    void dialog.accept();
  });
  await menu.getByRole("menuitem", { name: "Delete card" }).click();

  await expect(window.getByTestId("quick-find-result")).toHaveCount(0);
  await expect(window.getByText("Card deleted.")).toBeVisible();
  expect(
    (await request.get(`/v1/review/cards/${cardId}/content`)).status(),
  ).toBe(404);
});

test("double-clicking a card result opens it in the editor", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find dblclick ${suffix}`);
  const front = `QF dblclick card ${suffix}`;
  await makeCard(request, deckId, front);

  const review = await openReview(page);
  await expect(review.getByText(front)).toBeVisible();
  const window = await openQuickFind(page);
  await searchFor(window, front);

  await window
    .getByTestId("quick-find-result")
    .filter({ hasText: front })
    .getByText(front)
    .dblclick();
  await expect(window).toHaveCount(0);
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expect(notes.getByRole("textbox", { name: /front/i })).toContainText(
    front,
  );

  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(notes).toHaveCount(0);
  const restored = page.getByTestId("quick-find-window");
  await expect(restored).toBeVisible();
  await expect(restored.getByLabel("Find cards", { exact: true })).toHaveValue(
    front,
  );
  await expect(restored.getByTestId("quick-find-preview")).toContainText(
    front,
  );
});

test("a single card auto-resolves and hands off to a guest batch", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const restoreTimer = await showReviewTimer(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find guest ${suffix}`);
  const first = `QF guest A ${suffix}`;
  const second = `QF guest B ${suffix}`;
  await makeCard(request, deckId, first);
  await makeCard(request, deckId, second);
  await startSession(request, deckId);

  try {
    const review = await openReview(page);
    const live = await liveCardText(review, first, second);
    const target = live === first ? second : first;
    const before = await timerValue(review);

    const window = await openQuickFind(page);
    await searchFor(window, target);
    await window.getByLabel(`Select ${target}`).check();
    await expect(window.getByTestId("quick-find-selection-count")).toHaveText(
      "1 selected",
    );
    await window.getByTestId("quick-find-review").click();

    const preflight = window.getByTestId("quick-find-preflight");
    await expect(preflight).toBeVisible();
    await expect(window.getByTestId("quick-find-preflight-mode")).toContainText(
      "(auto)",
    );
    await expect(
      window.getByTestId("quick-find-preflight-eligible"),
    ).toHaveText("1 eligible");
    await window.getByTestId("quick-find-review-eligible").click();

    await expect(window).toHaveCount(0);
    await showReviewControls(review);
    await expect(review.getByTestId("review-guest-banner")).toContainText(
      "Guest review",
    );
    await expect(review.getByText(target, { exact: true })).toBeVisible();

    await review.getByTestId("review-guest-end").click();
    await expect(review.getByTestId("review-guest-banner")).toHaveCount(0);
    await expect(review.getByText(live, { exact: true })).toBeVisible();
    await page.waitForTimeout(1_100);
    expect(await timerValue(review)).toBeGreaterThan(before);
  } finally {
    await restoreTimer();
  }
});

test("a multi-card selection explains skips, offers Forced, and can be cancelled", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const restoreLimit = await setNewPerDay(request, 1);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find multi ${suffix}`);
  const prefix = `QF multi ${suffix}`;
  const first = `${prefix} A`;
  const second = `${prefix} B`;
  await makeCard(request, deckId, first);
  await makeCard(request, deckId, second);
  // Hold the Review pane on an unrelated card so the live-card skip does not
  // consume the one eligible new slot under test.
  const liveDeckId = await createDeck(request, `Quick Find multi live ${suffix}`);
  await makeCard(request, liveDeckId, `Selection anchor ${suffix}`);
  await startSession(request, liveDeckId);

  try {
    await openReview(page);
    const window = await openQuickFind(page);
    await searchFor(window, prefix);
    await expect(window.getByTestId("quick-find-result")).toHaveCount(2);

    // Ctrl-click adds the first card; the checkbox adds the second.
    await window
      .getByTestId("quick-find-result")
      .filter({ hasText: first })
      .click({ modifiers: ["Control"] });
    await window.getByLabel(`Select ${second}`).check();
    await expect(window.getByTestId("quick-find-selection-count")).toHaveText(
      "2 selected",
    );

    await window.getByTestId("quick-find-review").click();
    await expect(
      window.getByTestId("quick-find-preflight-eligible"),
    ).toHaveText("1 eligible");
    await expect(
      window.locator(
        '[data-testid="quick-find-skip-reason"][data-reason="over limit"]',
      ),
    ).toBeVisible();
    const forcedOffer = window.locator(
      '[data-testid="quick-find-use-mode"][data-mode="forced"]',
    );
    await expect(forcedOffer).toHaveText("Review as Forced");

    // Cancel leaves Quick Find open with the selection intact.
    await window.getByTestId("quick-find-cancel-preflight").click();
    await expect(window.getByTestId("quick-find-preflight")).toHaveCount(0);
    await expect(window).toBeVisible();
    await expect(window.getByTestId("quick-find-selection-count")).toHaveText(
      "2 selected",
    );

    await window.getByTestId("quick-find-review").click();
    await expect(
      window.locator(
        '[data-testid="quick-find-use-mode"][data-mode="forced"]',
      ),
    ).toBeVisible();
    await window
      .locator('[data-testid="quick-find-use-mode"][data-mode="forced"]')
      .click();
    await expect(window.getByTestId("quick-find-preflight-mode")).toHaveText(
      "Forced",
    );
    await expect(
      window.getByTestId("quick-find-preflight-eligible"),
    ).toHaveText("2 eligible");
    await window.getByTestId("quick-find-review-eligible").click();

    const review = page.getByTestId("review-panel");
    await showReviewControls(review);
    await expect(review.getByTestId("review-guest-banner")).toContainText(
      "Forced",
    );
    await review.getByTestId("review-guest-end").click();
    await expect(review.getByTestId("review-guest-banner")).toHaveCount(0);
  } finally {
    await restoreLimit();
  }
});

test("a suspended or buried card shows its reason and can be unblocked", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const suffix = Date.now();
  const deckId = await createDeck(request, `Quick Find blocked ${suffix}`);
  const front = `QF blocked card ${suffix}`;
  const cardId = await makeCard(request, deckId, front);

  expect((await request.post(`/v1/cards/${cardId}/suspend`)).ok()).toBeTruthy();

  const review = await openReview(page);
  let window = await openQuickFind(page);
  await searchFor(window, front);
  await window.getByLabel(`Select ${front}`).check();
  await window.getByTestId("quick-find-review").click();
  await expect(
    window.locator(
      '[data-testid="quick-find-skip-reason"][data-reason="suspended"]',
    ),
  ).toBeVisible();
  await expect(window.getByTestId("quick-find-preflight-mode")).toHaveText(
    "No mode serves this card",
  );
  await expect(window.getByTestId("quick-find-unblock")).toBeVisible();

  // Swap suspension for burial and search again so the row handle is fresh.
  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  expect((await request.delete(`/v1/cards/${cardId}/suspend`)).ok()).toBeTruthy();
  expect((await request.post(`/v1/cards/${cardId}/bury`)).ok()).toBeTruthy();
  window = await openQuickFind(page);
  await searchFor(window, front);
  await window.getByLabel(`Select ${front}`).check();
  await window.getByTestId("quick-find-review").click();
  await expect(
    window.locator(
      '[data-testid="quick-find-skip-reason"][data-reason="buried"]',
    ),
  ).toBeVisible();

  await window.getByTestId("quick-find-unblock").click();
  await expect(
    window.getByTestId("quick-find-preflight-eligible"),
  ).toHaveText("1 eligible");
  await expect(window.getByTestId("quick-find-preflight-mode")).toContainText(
    "(auto)",
  );
  await window.getByTestId("quick-find-review-eligible").click();

  await showReviewControls(review);
  await expect(review.getByTestId("review-guest-banner")).toContainText(
    "Guest review",
  );
  await expect(review.getByText(front, { exact: true })).toBeVisible();
  await gradeGuest(review);
  await expect(review.getByTestId("review-guest-banner")).toHaveCount(0);
  await expect.poll(() => historyLength(request, cardId)).toBe(1);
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
  await runCommand(page, "Detach pane to a window");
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
