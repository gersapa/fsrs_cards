import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Locator, Page } from "./fixtures/test";

import {
  openOverviewFromDecksMenu,
  selectActivity,
} from "./support/activity";
import { dismissReviewSummary } from "./support/review";


async function endAllSessions(request: APIRequestContext): Promise<void> {
  const response = await request.get(`/v1/sessions?limit=200`);
  if (!response.ok()) {
    return;
  }
  const sessions = (await response.json()) as Array<{
    session_id: string;
    status: string;
  }>;
  for (const session of sessions) {
    if (session.status === "active" || session.status === "paused") {
      await request.post(`/v1/sessions/${session.session_id}/end`, {
        data: { reason: "manual" },
      });
    }
  }
}

/**
 * The shared E2E library accumulates many new cards, so the suite cannot rely
 * on the preset's default allowances. Raise them for the test and restore the
 * original values afterwards.
 */
async function raiseDailyLimits(
  request: APIRequestContext,
): Promise<() => Promise<void>> {
  const presets = (await (await request.get(`/v1/presets`)).json()) as Array<{
    preset_id: string;
    version: number;
    new_per_day: number;
    reviews_per_day: number;
  }>;
  const preset = presets[0]!;
  const updated = await request.patch(`/v1/presets/${preset.preset_id}`, {
    data: { version: preset.version, new_per_day: 1000, reviews_per_day: 1000 },
  });
  expect(updated.ok()).toBeTruthy();
  const version = ((await updated.json()) as { version: number }).version;
  return async () => {
    await request.patch(`/v1/presets/${preset.preset_id}`, {
      data: {
        version,
        new_per_day: preset.new_per_day,
        reviews_per_day: preset.reviews_per_day,
      },
    });
  };
}

async function createDeck(
  request: APIRequestContext,
  name: string,
  parentId?: string,
): Promise<string> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const created = await request.post(`/v1/decks`, {
    data: { name, preset_id: decks[0]!.preset_id, parent_id: parentId ?? null },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

async function createCard(
  request: APIRequestContext,
  deckId: string,
  front: string,
): Promise<string> {
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back: "Set answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { cards: Array<{ card_id: string }> })
    .cards[0]!.card_id;
}

async function reviewOutsideSession(
  request: APIRequestContext,
  cardId: string,
  rating = 4,
): Promise<void> {
  const reviewed = await request.post(`/v1/reviews`, {
    data: { card_id: cardId, rating },
  });
  expect(reviewed.ok()).toBeTruthy();
}

async function openStartSession(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Start a session" })
    .click();
  const browser = page.getByTestId("browser-panel");
  await expect(browser).toBeVisible();
  return browser;
}

async function openDeckReview(page: Page, deckName: string): Promise<void> {
  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: deckName, exact: true })
    .click();
  await overview.getByRole("button", { name: "Study Now" }).click();
  await dismissReviewSummary(page);
}

test("a paused set drops a member reviewed in the stream on resume", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const restoreLimits = await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckName = `Paused set ${suffix}`;
  const firstFront = `Paused first ${suffix}`;
  const secondFront = `Paused second ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, firstFront);
  await createCard(request, deckId, secondFront);

  const started = await request.post(`/v1/sessions`, {
    data: {
      scope: { deck_ids: [deckId], include_new: true },
      settings: { randomization_mode: "off" },
      seed: 17,
    },
  });
  expect(started.ok()).toBeTruthy();
  const sessionId = ((await started.json()) as {
    session: { session_id: string };
  }).session.session_id;
  const paused = await request.post(`/v1/sessions/${sessionId}/pause`);
  expect(paused.ok()).toBeTruthy();

  try {
    await openDeckReview(page, deckName);
    const review = page.getByTestId("review-panel");
    await expect(review.getByTestId("resume-session")).toHaveCount(0);
    await expect(review.getByRole("button", { name: "Show answer" })).toBeVisible();

    const reviewedFront = (await review.getByText(firstFront).isVisible())
      ? firstFront
      : secondFront;
    const remainingFront =
      reviewedFront === firstFront ? secondFront : firstFront;

    await review.getByRole("button", { name: "Show answer" }).click();
    await review.getByRole("button", { name: /Good/ }).click();
    await expect(review.getByText(remainingFront)).toBeVisible();

    // Paused sets are resumed from Session History; Review has no controls for
    // another set.
    await selectActivity(page, "Review");
    await page
      .getByTestId("contextual-sidebar")
      .getByRole("button", { name: "Session history" })
      .click();
    await expect(page.getByTestId("history-panel")).toBeVisible();
    const row = page.locator(`tr[data-session-id="${sessionId}"]`);
    await expect(row).toBeVisible();
    await row.click();
    await page.getByTestId("history-resume").click();
    await dismissReviewSummary(page);

    await expect(review.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(review.getByText(/1 remaining/)).toBeVisible();
    await expect(review.getByText(reviewedFront)).toHaveCount(0);
    await expect(review.getByText(remainingFront)).toBeVisible();
  } finally {
    await endAllSessions(request);
    await restoreLimits();
  }
});

test("a filtered weighted set is composed from the Start Session launcher", async ({
  page,
  request,
}) => {
  await endAllSessions(request);
  const restoreLimits = await raiseDailyLimits(request);
  const suffix = Date.now();
  const parentName = `Set parent ${suffix}`;
  const firstFront = `Set alpha ${suffix}`;
  const secondFront = `Set beta ${suffix}`;
  const parentId = await createDeck(request, parentName);
  const alphaId = await createDeck(request, `Alpha ${suffix}`, parentId);
  const betaId = await createDeck(request, `Beta ${suffix}`, parentId);
  const alphaCard = await createCard(request, alphaId, firstFront);
  const betaCard = await createCard(request, betaId, secondFront);

  try {
    // Make both cards REVIEW-state and not due: a filtered universe with
    // eligible members for the weighted allocation.
    await reviewOutsideSession(request, alphaCard);
    await reviewOutsideSession(request, betaCard);

    const browser = await openStartSession(page);
    await browser.getByLabel("Scope deck").selectOption({ label: parentName });
    await browser.getByLabel(/Filtered set/).check();
    await browser.getByLabel(/Allocate by deck weights/).check();
    await browser.getByLabel("Target cards (optional)").fill("2");
    await browser.getByLabel(`Weight ${parentName}`, { exact: true }).check();
    await browser.getByRole("button", { name: "Start set" }).click();

    // Starting a set focuses Review and replaces the launcher pane.
    const review = page.getByTestId("review-panel");
    await expect(review.getByRole("button", { name: "Pause" })).toBeVisible();
    await dismissReviewSummary(page);
    await expect(review.getByText(/2 remaining/)).toBeVisible();

    const active = await request.get(`/v1/sessions/active`);
    expect(active.ok()).toBeTruthy();
    const state = (await active.json()) as {
      items: Array<{ source_kind: string }>;
      session: { mode: string };
    };
    expect(state.session.mode).toBe("filtered");
    expect(state.items).toHaveLength(2);
    expect(state.items.every((item) => item.source_kind === "filtered")).toBe(true);
  } finally {
    await endAllSessions(request);
    await restoreLimits();
  }
});
