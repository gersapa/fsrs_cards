import { expect, test } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
} from "./support/activity";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

async function endActiveSession(request: APIRequestContext): Promise<void> {
  const response = await request.get(`${API}/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string };
  } | null;
  if (active) {
    await request.post(`${API}/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

async function createDeck(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const created = await request.post(`${API}/v1/decks`, {
    data: { name, preset_id: decks[0]!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { deck_id: string }).deck_id;
}

async function createCard(
  request: APIRequestContext,
  deckId: string,
  front: string,
  back = "Stream answer",
  priority = 3,
): Promise<string> {
  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back },
      priority,
    },
  });
  expect(created.ok()).toBeTruthy();
  return ((await created.json()) as { cards: Array<{ card_id: string }> })
    .cards[0]!.card_id;
}

async function openDeckReview(page: Page, deckName: string): Promise<void> {
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: deckName, exact: true })
    .click();
  await overview.getByRole("button", { name: "Study Now" }).click();
}

test("the stream reviews a due card and recalculates on reload", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Stream deck ${suffix}`;
  const front = `Stream question ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, front);

  await page.goto("/");
  await openDeckReview(page, deckName);

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(review.getByTestId("review-scope")).toContainText(deckName);
  await expect(review.getByText(front)).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Start a session" }),
  ).toHaveCount(0);

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Stream answer")).toBeVisible();
  await review.getByRole("button", { name: /Good/ }).click();

  await expect(review.getByTestId("review-empty")).toContainText(
    `Nothing is due in ${deckName}.`,
  );

  await page.reload();
  const reloaded = page.getByTestId("review-panel");
  await expect(reloaded).toBeVisible();
  await expect(reloaded.getByText(front)).toHaveCount(0);
});

test("the stream is scoped to the deck being studied", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const firstDeck = `Stream A ${suffix}`;
  const secondDeck = `Stream B ${suffix}`;
  const firstFront = `First stream question ${suffix}`;
  const secondFront = `Second stream question ${suffix}`;
  const firstId = await createDeck(request, firstDeck);
  const secondId = await createDeck(request, secondDeck);
  await createCard(request, firstId, firstFront);
  await createCard(request, secondId, secondFront);

  await page.goto("/");
  await openDeckReview(page, firstDeck);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(firstFront)).toBeVisible();
  await expect(review.getByText(secondFront)).toHaveCount(0);
});

test("a multiple-choice card is served without a session", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Stream MC ${suffix}`;
  const prompt = `Stream MC prompt ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "multiple_choice",
      deck_id: deckId,
      fields: {
        front: prompt,
        choice_1: "Correct choice",
        choice_2: "Wrong choice",
        correct: "a",
      },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openDeckReview(page, deckName);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(prompt)).toBeVisible();
  await review.getByRole("radio", { name: /Correct choice/ }).check();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Correct", { exact: true })).toBeVisible();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-empty")).toContainText(
    `Nothing is due in ${deckName}.`,
  );
});

test("a paused session is reachable from the stream", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Stream paused ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, `Paused stream question ${suffix}`);

  const started = await request.post(`${API}/v1/sessions`, {
    data: {
      scope: { deck_ids: [deckId], include_new: true },
      settings: { randomization_mode: "off" },
    },
  });
  expect(started.ok()).toBeTruthy();
  const sessionId = ((await started.json()) as {
    session: { session_id: string };
  }).session.session_id;
  const paused = await request.post(`${API}/v1/sessions/${sessionId}/pause`);
  expect(paused.ok()).toBeTruthy();

  try {
    await page.goto("/");
    await openActivityPanel(page, "Review", "Review");
    const review = page.getByTestId("review-panel");
    await expect(review.getByTestId("resume-session").first()).toBeVisible();
    await review.getByTestId("resume-session").first().click();
    await expect(review.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(review.getByText(`Paused stream question ${suffix}`)).toBeVisible();
  } finally {
    await request.post(`${API}/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});

test("card actions refetch the stream after removing the current card", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Stream actions ${suffix}`;
  const firstFront = `Bury stream question ${suffix}`;
  const secondFront = `Next stream question ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, firstFront, "Stream answer", 5);
  await createCard(request, deckId, secondFront, "Stream answer", 1);

  await page.goto("/");
  await openDeckReview(page, deckName);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(firstFront)).toBeVisible();
  await review.getByRole("button", { name: "Card actions", exact: true }).click();
  await review.getByRole("menuitem", { name: "Bury card", exact: true }).click();
  await expect(review.getByText(secondFront)).toBeVisible();
  await expect(review.getByText(firstFront)).toHaveCount(0);
});

test("a type-in-the-answer card compares the typed response", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Typed ${suffix}`;
  const deckId = await createDeck(request, deckName);
  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "basic_type_in_answer",
      deck_id: deckId,
      fields: { front: "Capital of France?", back: "Paris" },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await review.getByLabel("Type the answer").fill("paris");
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(
    review.getByText(/Your answer:.*Correct/),
  ).toBeVisible();
  await review.getByRole("button", { name: /Good/ }).click();
});

test("formatted card text renders in the review face", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Markdown ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(
    request,
    deckId,
    `**Bold** question ${suffix}`,
    "- item one\n- <u>item two</u>",
  );

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.locator("strong")).toHaveText("Bold");
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("item one")).toBeVisible();
  await expect(review.locator("u")).toHaveText("item two");
  await review.getByRole("button", { name: /Good/ }).click();
});
