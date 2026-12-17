import { expect, test } from "./fixtures/test";
import type { APIRequestContext, Page } from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
  selectActivity,
} from "./support/activity";
import { dismissReviewSummary, showReviewControls } from "./support/review";


async function endActiveSession(request: APIRequestContext): Promise<void> {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string };
  } | null;
  if (active) {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

async function createDeck(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const created = await request.post(`/v1/decks`, {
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
  importanceTier: "a" | "b" | "c" = "c",
): Promise<string> {
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back },
      importance_tier: importanceTier,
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
  await dismissReviewSummary(page);
}

/** Keep the graded card on screen until Next card is pressed. */
async function enableReviewPause(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const toggle = page
    .getByTestId("settings-panel")
    .getByTestId("review-next-card-toggle");
  await expect(toggle).toBeVisible();
  await toggle.check();
  await expect(toggle).toBeChecked();
}

async function openSessionHistory(page: Page): Promise<void> {
  await selectActivity(page, "Review");
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Session history" })
    .click();
  await expect(page.getByTestId("history-panel")).toBeVisible();
}

test("Review surfaces help in the header and card actions", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Review help ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, `Review help question ${suffix}`);

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await showReviewControls(review);
  await expect(
    review.getByRole("button", { name: "Help for Review" }),
  ).toBeVisible();

  await review.getByRole("button", { name: "Card actions" }).click();
  const menu = review.getByRole("dialog", { name: "Card actions" });
  await expect(
    menu.getByRole("button", { name: "Help for card actions" }),
  ).toBeVisible();
});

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
  await showReviewControls(review);
  await expect(review.getByTestId("review-scope")).toContainText(deckName);
  await expect(review.getByText(front)).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Start a session" }),
  ).toHaveCount(0);

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByText("Stream answer")).toBeVisible();
  await review.getByRole("button", { name: /Good/ }).click();

  await expect(review.getByTestId("review-complete")).toContainText(deckName);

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
  const created = await request.post(`/v1/notes`, {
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
  await expect(review.getByTestId("review-complete")).toContainText(deckName);
});

test("a paused set is resumed from Session History, not Review", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Stream paused ${suffix}`;
  const question = `Paused stream question ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, question);

  const started = await request.post(`/v1/sessions`, {
    data: {
      scope: { deck_ids: [deckId], include_new: true },
      settings: { randomization_mode: "off" },
    },
  });
  expect(started.ok()).toBeTruthy();
  const sessionId = ((await started.json()) as {
    session: { session_id: string };
  }).session.session_id;
  const paused = await request.post(`/v1/sessions/${sessionId}/pause`);
  expect(paused.ok()).toBeTruthy();

  try {
    await page.goto("/");
    await openActivityPanel(page, "Review", "Review");
    const review = page.getByTestId("review-panel");
    await showReviewControls(review);
    await expect(review.getByTestId("review-scope")).toBeVisible();
    await expect(review.getByTestId("resume-session")).toHaveCount(0);

    await openSessionHistory(page);
    const row = page.locator(`tr[data-session-id="${sessionId}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText(`Deck: ${deckName}`);
    await row.click();
    await page.getByTestId("history-resume").click();
    await dismissReviewSummary(page);

    await showReviewControls(review);
    await expect(review.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(review.getByText(question)).toBeVisible();
  } finally {
    await request.post(`/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});

test("Study Now pauses a running set instead of refusing", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const runningDeck = `Running set ${suffix}`;
  const targetDeck = `Study target ${suffix}`;
  const targetFront = `Target question ${suffix}`;
  const runningId = await createDeck(request, runningDeck);
  const targetId = await createDeck(request, targetDeck);
  await createCard(request, runningId, `Running question ${suffix}`);
  await createCard(request, targetId, targetFront);

  const started = await request.post(`/v1/sessions`, {
    data: {
      scope: { deck_ids: [runningId], include_new: true },
      settings: { randomization_mode: "off" },
    },
  });
  expect(started.ok()).toBeTruthy();
  const sessionId = ((await started.json()) as {
    session: { session_id: string };
  }).session.session_id;

  try {
    await page.goto("/");
    await openDeckReview(page, targetDeck);

    // The requested deck opens immediately and Review carries no controls for
    // the set that was paused.
    const review = page.getByTestId("review-panel");
    await expect(review.getByText(targetFront)).toBeVisible();
    await expect(review.getByTestId("resume-session")).toHaveCount(0);

    const active = await request.get(`/v1/sessions/active`);
    expect(await active.json()).toBeNull();
    const list = await request.get(`/v1/sessions?limit=20`);
    const sessions = (await list.json()) as Array<{
      session_id: string;
      status: string;
    }>;
    expect(
      sessions.find((session) => session.session_id === sessionId)?.status,
    ).toBe("paused");
  } finally {
    await request.post(`/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});

test("a set paused by a newer set is restarted from Session History", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const pausedDeck = `Paused among sets ${suffix}`;
  const runningDeck = `Running among sets ${suffix}`;
  const pausedFront = `Paused among sets question ${suffix}`;
  const runningFront = `Running among sets question ${suffix}`;
  const pausedId = await createDeck(request, pausedDeck);
  const runningId = await createDeck(request, runningDeck);
  await createCard(request, pausedId, pausedFront);
  await createCard(request, runningId, runningFront);

  async function start(deckId: string): Promise<string> {
    const response = await request.post(`/v1/sessions`, {
      data: {
        scope: { deck_ids: [deckId], include_new: true },
        settings: { randomization_mode: "off" },
      },
    });
    expect(response.ok()).toBeTruthy();
    return ((await response.json()) as { session: { session_id: string } })
      .session.session_id;
  }

  // Starting the second set pauses the first through the one-running-set rule.
  const pausedSessionId = await start(pausedId);
  const runningSessionId = await start(runningId);

  try {
    await page.goto("/");
    await openActivityPanel(page, "Review", "Review");

    const review = page.getByTestId("review-panel");
    await expect(review.getByText(runningFront)).toBeVisible();
    await expect(review.getByTestId("resume-session")).toHaveCount(0);

    await openSessionHistory(page);
    const row = page.locator(`tr[data-session-id="${pausedSessionId}"]`);
    await expect(row).toBeVisible();
    await expect(row.locator('[data-status="paused"]')).toBeVisible();
    await expect(row).toContainText(`Deck: ${pausedDeck}`);
    await row.click();
    await page.getByTestId("history-resume").click();
    await dismissReviewSummary(page);

    await showReviewControls(review);
    await expect(review.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(review.getByText(pausedFront)).toBeVisible();
  } finally {
    await request.post(`/v1/sessions/${runningSessionId}/end`, {
      data: { reason: "manual" },
    });
    await request.post(`/v1/sessions/${pausedSessionId}/end`, {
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
  await createCard(request, deckId, firstFront, "Stream answer", "a");
  await createCard(request, deckId, secondFront, "Stream answer", "c");

  await page.goto("/");
  await openDeckReview(page, deckName);

  const review = page.getByTestId("review-panel");
  await expect(review.getByText(firstFront)).toBeVisible();
  await review.getByRole("button", { name: "Card actions", exact: true }).click();
  await review.getByRole("button", { name: "Bury card", exact: true }).click();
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
  const created = await request.post(`/v1/notes`, {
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

test("editing an ungraded stream card returns to that card", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Stream ungraded edit ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, `Stream ungraded first ${suffix}`);
  await createCard(request, deckId, `Stream ungraded second ${suffix}`);

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toBeVisible();
  const shown = (await front.innerText()).trim();

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes
    .getByRole("textbox", { name: /back/i })
    .fill(`Edited ungraded answer ${suffix}`);
  await page.keyboard.press("Control+s");
  await expect(
    notes.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Control+w");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  await expect(review.locator('[data-card-side="front"]')).toHaveText(shown);
  await expect(review.getByText(`Edited ungraded answer ${suffix}`)).toBeHidden();
});

test("editing the graded stream card keeps it on screen until Next card", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Stream edit ${suffix}`;
  const front = `Stream edit question ${suffix}`;
  const deckId = await createDeck(request, deckName);
  await createCard(request, deckId, front, `Stream edit answer ${suffix}`);

  await page.goto("/");
  await enableReviewPause(page);
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  const editedBack = `Edited stream answer ${suffix}`;
  await notes.getByRole("textbox", { name: /back/i }).fill(editedBack);
  await page.keyboard.press("Control+s");
  await expect(
    notes.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Control+w");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // The graded card left the stream, but the pause still holds the advance and
  // its rendered answer is refreshed from the saved note.
  await expect(review.getByText(front)).toBeVisible();
  await expect(
    review.locator('[data-card-side="back"]').getByText(editedBack),
  ).toBeVisible();
  await expect(review.getByTestId("review-next")).toBeVisible();
});

test("changing importance in the stream keeps the current card on screen", async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  const suffix = Date.now();
  const deckName = `Stream importance ${suffix}`;
  const deckId = await createDeck(request, deckName);
  for (let index = 0; index < 8; index += 1) {
    await createCard(
      request,
      deckId,
      `Stream importance ${suffix} ${index}`,
      "Stream answer",
    );
  }

  await page.goto("/");
  await openDeckReview(page, deckName);
  const review = page.getByTestId("review-panel");
  const front = review.locator('[data-card-side="front"]');
  await expect(front).toBeVisible();
  const shown = (await front.innerText()).trim();

  // Importance sorts the stream; its refresh must not swap the card the edit
  // was just made on for another card with the default tier.
  await page.keyboard.press("p");
  const properties = page.getByTestId("card-properties-menu");
  await expect(properties).toBeVisible();
  await expect(
    properties.locator('[data-properties-row="importance"]:focus'),
  ).toHaveCount(1);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(properties).toHaveCount(0);
  await expect(review.getByTestId("review-card-meta")).toContainText("Vital");
  await expect(review.locator('[data-card-side="front"]')).toHaveText(shown);
});
