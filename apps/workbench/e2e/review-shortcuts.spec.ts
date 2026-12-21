import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { runCommand } from "./support/commands";
import type { APIRequestContext, Page } from "./fixtures/test";


interface DeckRow {
  deck_id: string;
  preset_id: string;
}

async function createDeck(request: APIRequestContext, name: string): Promise<string> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as DeckRow[];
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
  back = "Shortcut answer",
): Promise<{ noteId: string; cardId: string }> {
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back },
    },
  });
  expect(created.ok()).toBeTruthy();
  const note = (await created.json()) as {
    note_id: string;
    cards: Array<{ card_id: string }>;
  };
  return { noteId: note.note_id, cardId: note.cards[0]!.card_id };
}

async function startSession(request: APIRequestContext, deckId: string): Promise<void> {
  const started = await request.post(`/v1/sessions`, {
    data: {
      scope: { deck_ids: [deckId], include_new: true },
      allow_ahead: false,
      start_ahead: false,
      ahead_horizon_days: 1,
      settings: { randomization_mode: "off" },
    },
  });
  expect(started.ok()).toBeTruthy();
}

/** Keep the graded card on screen until Next card, like the pause e2e. */
async function enableReviewPause(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const toggle = page
    .getByTestId("settings-panel")
    .getByTestId("review-next-card-toggle");
  await expect(toggle).toBeVisible();
  await toggle.check();
  await expect(toggle).toBeChecked();
}

async function latestRating(request: APIRequestContext, cardId: string): Promise<number> {
  const response = await request.get(`/v1/cards/${cardId}/history`);
  expect(response.ok()).toBeTruthy();
  const logs = (await response.json()) as Array<{ rating: number }>;
  return logs[logs.length - 1]!.rating;
}

// A failed assertion must not leave an active session behind for the specs
// that share this library.
test.afterEach(async ({ request }) => {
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
});

test("rating keys follow the profile settings and Space/Enter rate Good", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Shortcut deck ${stamp}`);
  const first = await createCard(request, deckId, `First shortcut card ${stamp}`);
  await startSession(request, deckId);

  // Seed non-default keys so the panel's asynchronous load is observable.
  const initial = (await (await request.get(`/v1/settings`)).json()) as {
    version: number;
  };
  const seeded = await request.patch(`/v1/settings`, {
    data: {
      version: initial.version,
      rating_keys: { "1": "q", "2": "w", "3": "e", "4": "r" },
    },
  });
  expect(seeded.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("settings-panel");
  await expect(settings.getByRole("heading", { name: "Review shortcuts" })).toBeVisible();
  const again = settings.getByLabel("Again", { exact: true });
  await expect(again).toHaveValue("q");
  await again.fill("a");
  await settings.getByLabel("Hard", { exact: true }).fill("s");
  await settings.getByLabel("Good", { exact: true }).fill("d");
  await settings.getByLabel("Easy", { exact: true }).fill("f");
  await expect(again).toHaveValue("a");
  await settings.getByRole("button", { name: "Save review shortcuts" }).click();
  await expect(page.getByText("Review shortcut keys saved.")).toBeVisible();
  const saved = (await (await request.get(`/v1/settings`)).json()) as {
    rating_keys: Record<string, string>;
  };
  expect(saved.rating_keys).toEqual({ "1": "a", "2": "s", "3": "d", "4": "f" });

  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(`First shortcut card ${stamp}`)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByRole("button", { name: /Hard/ })).toHaveAttribute(
    "title",
    "Hard (s)",
  );
  await page.keyboard.press("s");
  await expect(review.getByText(`First shortcut card ${stamp}`)).toHaveCount(0);
  expect(await latestRating(request, first.cardId)).toBe(2);

  // Space submits Good on the answer side.
  const second = await createCard(request, deckId, `Space shortcut card ${stamp}`);
  await startSession(request, deckId);
  await page.reload();
  await openActivityPanel(page, "Review", "Review");
  await expect(review.getByText(`Space shortcut card ${stamp}`)).toBeVisible();
  // Focusing an activity button would make Space activate it instead of rating.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Space");
  await expect(review.getByText("Shortcut answer")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(review.getByText(`Space shortcut card ${stamp}`)).toHaveCount(0);
  expect(await latestRating(request, second.cardId)).toBe(3);

  // Enter submits Good as well.
  const third = await createCard(request, deckId, `Enter shortcut card ${stamp}`);
  await startSession(request, deckId);
  await page.reload();
  await openActivityPanel(page, "Review", "Review");
  await expect(review.getByText(`Enter shortcut card ${stamp}`)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await page.keyboard.press("Enter");
  await expect(review.getByText(`Enter shortcut card ${stamp}`)).toHaveCount(0);
  expect(await latestRating(request, third.cardId)).toBe(3);
});

test("Alt+B buries the current card and advances the queue", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Bury shortcut deck ${stamp}`);
  const firstFront = `Bury first card ${stamp}`;
  const secondFront = `Bury second card ${stamp}`;
  const first = await createCard(request, deckId, firstFront);
  const second = await createCard(request, deckId, secondFront);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect
    .poll(
      async () =>
        (await review.getByText(firstFront).count()) +
        (await review.getByText(secondFront).count()),
    )
    .toBe(1);
  const shownFirst = (await review.getByText(firstFront).count()) === 1;
  const shown = shownFirst ? firstFront : secondFront;
  const hidden = shownFirst ? secondFront : firstFront;
  const buriedCardId = shownFirst ? first.cardId : second.cardId;

  await page.keyboard.press("Alt+b");
  await expect(review.getByText(hidden)).toBeVisible();
  await expect(review.getByText(shown)).toHaveCount(0);

  const burial = await request.get(`/v1/cards/${buriedCardId}/burial`);
  expect(burial.ok()).toBeTruthy();
  expect(((await burial.json()) as { buried: boolean }).buried).toBe(true);
});

test("Alt+B buries after Show answer and advances the queue", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Bury answer deck ${stamp}`);
  const firstFront = `Bury answer first ${stamp}`;
  const secondFront = `Bury answer second ${stamp}`;
  const first = await createCard(request, deckId, firstFront, `Back A ${stamp}`);
  const second = await createCard(
    request,
    deckId,
    secondFront,
    `Back B ${stamp}`,
  );
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect
    .poll(
      async () =>
        (await review.getByText(firstFront).count()) +
        (await review.getByText(secondFront).count()),
    )
    .toBe(1);
  const shownFirst = (await review.getByText(firstFront).count()) === 1;
  const shown = shownFirst ? first : second;
  const shownBack = shownFirst ? `Back A ${stamp}` : `Back B ${stamp}`;
  const hiddenFront = shownFirst ? secondFront : firstFront;

  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review.getByTestId("review-ratings")).toBeVisible();
  await expect(review.getByText(shownBack)).toBeVisible();
  // Show answer unmounts the focused button; focus must return to the Review
  // surface for the chord to resolve inside this pane on the desktop shell.
  await expect
    .poll(async () =>
      review.evaluate((root) => root.contains(document.activeElement)),
    )
    .toBe(true);

  await page.keyboard.press("Alt+b");
  await expect(review.getByText(hiddenFront)).toBeVisible();
  await expect(review.getByTestId("review-ratings")).toHaveCount(0);

  const burial = await request.get(`/v1/cards/${shown.cardId}/burial`);
  expect(burial.ok()).toBeTruthy();
  expect(((await burial.json()) as { buried: boolean }).buried).toBe(true);
});

test("Alt+B buries the graded card during the Next card pause", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Bury pause deck ${stamp}`);
  const firstFront = `Bury pause first ${stamp}`;
  const secondFront = `Bury pause second ${stamp}`;
  const first = await createCard(request, deckId, firstFront, `Back A ${stamp}`);
  const second = await createCard(
    request,
    deckId,
    secondFront,
    `Back B ${stamp}`,
  );
  await startSession(request, deckId);

  await page.goto("/");
  await enableReviewPause(page);
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect
    .poll(
      async () =>
        (await review.getByText(firstFront).count()) +
        (await review.getByText(secondFront).count()),
    )
    .toBe(1);
  const shownFirst = (await review.getByText(firstFront).count()) === 1;
  const shown = shownFirst ? first : second;
  const shownBack = shownFirst ? `Back A ${stamp}` : `Back B ${stamp}`;
  const hiddenFront = shownFirst ? secondFront : firstFront;

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();
  await expect(review.getByTestId("review-next")).toBeFocused();
  await expect(review.getByText(shownBack)).toBeVisible();

  await page.keyboard.press("Alt+b");
  await expect(review.getByTestId("review-next")).toHaveCount(0);
  await expect(review.getByText(hiddenFront)).toBeVisible();
  await expect(review.getByText(shownBack)).toHaveCount(0);

  const burial = await request.get(`/v1/cards/${shown.cardId}/burial`);
  expect(burial.ok()).toBeTruthy();
  expect(((await burial.json()) as { buried: boolean }).buried).toBe(true);
});

test("Settings lists the active keys and classified placeholders", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByTestId("settings-panel");
  const pane = settings.getByTestId("keyboard-shortcuts");
  await expect(pane).toBeVisible();
  await expect(
    settings.getByRole("heading", { name: "Keyboard shortcuts", level: 2 }),
  ).toBeVisible();
  await expect(
    pane.getByTestId("shortcut-group-review").getByText("Alt+B"),
  ).toBeVisible();
  await expect(
    pane.getByTestId("shortcut-group-review").getByText("Review navigation"),
  ).toBeVisible();
  await expect(
    pane.getByTestId("shortcut-group-overview").getByText("Study Now"),
  ).toBeVisible();
  const tools = pane.getByTestId("shortcut-group-card-tools");
  await expect(tools.getByText("Open the flag palette")).toBeVisible();
  await expect(tools.getByText("Open Card properties")).toBeVisible();
  await expect(tools.getByText("Open Card actions")).toBeVisible();
  await expect(tools.getByText("Open card stats")).toBeVisible();
  const card = pane.getByTestId("shortcut-group-card");
  await expect(card.getByText("Delete card")).toBeVisible();
  await expect(card.getByText("Not assigned").first()).toBeVisible();
  await expect(pane.getByTestId("shortcut-group-note")).toContainText("Bury note");
  await expect(pane.getByTestId("shortcut-group-deck-media")).toContainText(
    "Deck options",
  );
  await expect(pane.getByTestId("shortcut-group-assistant")).toContainText(
    "Explain this card",
  );
});

test("E opens the current note for editing during review", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Edit shortcut deck ${stamp}`);
  const front = `Edit shortcut card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await page.keyboard.press("e");

  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  const field = notes.getByRole("textbox", { name: "front" });
  await expect(field).toBeVisible();
  await expect
    .poll(async () =>
      field.evaluate(
        (element) =>
          (element as HTMLInputElement).value ?? element.textContent ?? "",
      ),
    )
    .toContain(front);
  // The editor opens ready to type: the first field already owns the caret.
  await expect(field).toBeFocused();
});

test("a rating key set to E wins on the answer side", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Edit precedence deck ${stamp}`);
  const front = `Edit precedence card ${stamp}`;
  const card = await createCard(request, deckId, front);
  await startSession(request, deckId);

  const initial = (await (await request.get(`/v1/settings`)).json()) as {
    version: number;
  };
  const seeded = await request.patch(`/v1/settings`, {
    data: {
      version: initial.version,
      rating_keys: { "1": "1", "2": "2", "3": "e", "4": "4" },
    },
  });
  expect(seeded.ok()).toBeTruthy();

  try {
    await page.goto("/");
    await openActivityPanel(page, "Review", "Review");
    const review = page.getByTestId("review-panel");
    await expect(review.getByText(front)).toBeVisible();
    await review.getByRole("button", { name: "Show answer" }).click();
    await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();
    await page.keyboard.press("e");

    await expect
      .poll(async () => {
        const response = await request.get(`/v1/cards/${card.cardId}/history`);
        const logs = (await response.json()) as Array<{ rating: number }>;
        return logs.length ? logs[logs.length - 1]!.rating : 0;
      })
      .toBe(3);
    await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  } finally {
    const current = (await (await request.get(`/v1/settings`)).json()) as {
      version: number;
    };
    await request.patch(`/v1/settings`, {
      data: {
        version: current.version,
        rating_keys: { "1": "1", "2": "2", "3": "3", "4": "4" },
      },
    });
  }
});

test("a rating key set to P wins on the answer side but Alt+P opens properties", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Tool precedence deck ${stamp}`);
  const front = `Tool precedence card ${stamp}`;
  const card = await createCard(request, deckId, front);
  await startSession(request, deckId);

  const initial = (await (await request.get(`/v1/settings`)).json()) as {
    version: number;
  };
  const seeded = await request.patch(`/v1/settings`, {
    data: {
      version: initial.version,
      rating_keys: { "1": "1", "2": "2", "3": "p", "4": "4" },
    },
  });
  expect(seeded.ok()).toBeTruthy();

  try {
    await page.goto("/");
    await openActivityPanel(page, "Review", "Review");
    const review = page.getByTestId("review-panel");
    await expect(review.getByText(front)).toBeVisible();
    await review.getByRole("button", { name: "Show answer" }).click();
    await expect(review.getByRole("button", { name: /Good/ })).toBeVisible();

    // Alt reaches the tool even while the rating key owns the plain letter.
    await page.keyboard.press("Alt+p");
    const properties = page.getByTestId("card-properties-menu");
    await expect(properties).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(properties).toHaveCount(0);

    // The plain letter still rates Good.
    await page.keyboard.press("p");
    await expect
      .poll(async () => {
        const response = await request.get(`/v1/cards/${card.cardId}/history`);
        const logs = (await response.json()) as Array<{ rating: number }>;
        return logs.length ? logs[logs.length - 1]!.rating : 0;
      })
      .toBe(3);
  } finally {
    const current = (await (await request.get(`/v1/settings`)).json()) as {
      version: number;
    };
    await request.patch(`/v1/settings`, {
      data: {
        version: current.version,
        rating_keys: { "1": "1", "2": "2", "3": "3", "4": "4" },
      },
    });
  }
});

test("closing the editor opened from Review returns to the same card", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Editor return deck ${stamp}`);
  const firstFront = `Editor return first ${stamp}`;
  const secondFront = `Editor return second ${stamp}`;
  await createCard(request, deckId, firstFront);
  await createCard(request, deckId, secondFront);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(firstFront)).toBeVisible();
  const shown = firstFront;

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(review.getByText(shown)).toBeVisible();
});

test("editing a card keeps the earlier-card trail", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Editor trail deck ${stamp}`);
  const firstFront = `Editor trail first ${stamp}`;
  const secondFront = `Editor trail second ${stamp}`;
  await createCard(request, deckId, firstFront);
  await createCard(request, deckId, secondFront);
  await startSession(request, deckId);

  await page.goto("/");
  await enableReviewPause(page);
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(firstFront)).toBeVisible();

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await review.getByTestId("review-next").click();
  await expect(review.getByText(secondFront)).toBeVisible();
  await expect(review.getByTestId("review-history-footer")).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Older graded card" }),
  ).toBeEnabled();

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(review.getByText(secondFront)).toBeVisible();
  await expect(review.getByTestId("review-history-footer")).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Older graded card" }),
  ).toBeEnabled();

  await page.keyboard.press("Control+ArrowLeft");
  await expect(review.getByTestId("review-peek")).toBeVisible();
  await expect(
    review.getByTestId("review-peek-announcement"),
  ).toContainText("Past card 1 of 1");
  await expect(
    review.getByTestId("review-peek-card").getByText(firstFront),
  ).toBeVisible();
});

test("E opens the editor while Review is in Focus mode", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Focus edit deck ${stamp}`);
  const front = `Focus edit card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.focus();
  await page.keyboard.press("o");
  await expect(review).toHaveAttribute("data-review-presentation", "focus");
  await page.keyboard.press("e");
  await expect(page.getByTestId("notes-panel")).toBeVisible();
});

test("closing the editor opened from Theater returns to the same card", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Theater return deck ${stamp}`);
  const front = `Theater return card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(review.getByText(front)).toBeVisible();
});

test("E opens the editor while Review is in Theater mode", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Theater edit deck ${stamp}`);
  const front = `Theater edit card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.focus();
  await page.keyboard.press("t");
  await expect(review).toHaveAttribute("data-review-presentation", "theater");
  await page.keyboard.press("e");
  await expect(page.getByTestId("notes-panel")).toBeVisible();
});

test("a detached Review window keeps its review keys", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Detached keys deck ${stamp}`);
  const front = `Detached keys card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();
  await review.focus();

  const popupPromise = page.waitForEvent("popup");
  await runCommand(page, "Detach pane to a window");
  const popup = await popupPromise;
  const detached = popup.getByTestId("review-panel");
  await expect(detached.getByText(front)).toBeVisible();

  // The key listeners rebind to the popout document after the move.
  await detached.focus();
  await popup.keyboard.press(" ");
  await expect(detached.getByRole("button", { name: /Good/ })).toBeVisible();
});

test("closing a detached editor window returns to the review card", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Detached editor return deck ${stamp}`);
  const front = `Detached editor return ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  await page.keyboard.press("e");
  await expect(page.getByTestId("notes-panel")).toBeVisible();

  const popupPromise = page.waitForEvent("popup");
  await runCommand(page, "Detach pane to a window");
  const popup = await popupPromise;
  await expect(popup.getByTestId("notes-panel")).toBeVisible();

  await popup.close();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(page.getByTestId("review-panel").getByText(front)).toBeVisible();
});

test("Ctrl+S saves and Ctrl+W returns to Review from the editor", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Editor chords deck ${stamp}`);
  const front = `Editor chords card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  const back = notes.getByRole("textbox", { name: /back/i });
  await back.fill(`Edited back ${stamp}`);

  await page.keyboard.press("Control+s");
  // A successful save turns the draft into a saved note (edit-only actions).
  await expect(notes.getByRole("button", { name: "Delete note" })).toBeVisible();
  await expect(notes.getByRole("button", { name: "Save", exact: true })).toBeEnabled();

  // Saved work closes without the discard prompt and returns to the card.
  await page.keyboard.press("Control+w");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(
    page.getByTestId("review-panel").getByText(front),
  ).toBeVisible();
});

test("editing a graded card during the Next card pause returns to that card", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Pause edit deck ${stamp}`);
  const firstFront = `Pause edit first ${stamp}`;
  const firstBack = `Pause edit answer ${stamp}`;
  const secondFront = `Pause edit second ${stamp}`;
  const first = await createCard(request, deckId, firstFront, firstBack);
  await createCard(request, deckId, secondFront);
  await startSession(request, deckId);

  await page.goto("/");
  await enableReviewPause(page);
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(firstFront)).toBeVisible();

  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();
  await expect(review.getByTestId("review-next")).toBeVisible();

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  const editedBack = `Edited pause answer ${stamp}`;
  await notes.getByRole("textbox", { name: /back/i }).fill(editedBack);
  await page.keyboard.press("Control+s");
  await expect(notes.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  await page.keyboard.press("Control+w");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);

  // The pause held the queue: the graded card, its edited answer, and the
  // Next card action are all still here.
  await expect(review.getByText(firstFront)).toBeVisible();
  await expect(
    review.locator('[data-card-side="back"]').getByText(editedBack),
  ).toBeVisible();
  await expect(review.getByTestId("review-next")).toBeVisible();

  // Restoring the pause must not write a second review log.
  const history = await request.get(`/v1/cards/${first.cardId}/history`);
  expect(history.ok()).toBeTruthy();
  expect(((await history.json()) as unknown[]).length).toBe(1);

  await review.getByTestId("review-next").click();
  await expect(review.getByText(secondFront)).toBeVisible();
});

test("Ctrl+W during an in-flight save waits for it instead of asking to discard", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `In-flight save deck ${stamp}`);
  const front = `In-flight save card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await notes
    .getByRole("textbox", { name: /back/i })
    .fill(`Edited back ${stamp}`);

  // Hold the note PATCH open so Ctrl+W lands while the save is still running.
  let releaseSave = () => {};
  let markSaveStarted = () => {};
  const holdSave = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  const saveStarted = new Promise<void>((resolve) => {
    markSaveStarted = resolve;
  });
  await page.route(/\/v1\/notes\/[^/]+$/, async (route) => {
    if (route.request().method() !== "PATCH") {
      await route.continue();
      return;
    }
    markSaveStarted();
    await holdSave;
    await route.continue();
  });

  await page.keyboard.press("Control+s");
  await saveStarted;
  await page.keyboard.press("Control+w");
  // Give the editor a render to show a prompt it must not show.
  await page.waitForTimeout(150);
  await expect(
    notes.getByRole("dialog", { name: "Close without saving" }),
  ).toHaveCount(0);
  await expect(notes).toBeVisible();

  releaseSave();
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(
    page.getByTestId("review-panel").getByText(front),
  ).toBeVisible();
});

test("clicking Save keeps Ctrl+W working and returns to Review", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Mouse save deck ${stamp}`);
  const front = `Mouse save card ${stamp}`;
  await createCard(request, deckId, front);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(front)).toBeVisible();

  await page.keyboard.press("e");
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("textbox", { name: /back/i }).fill(`Mouse save back ${stamp}`);
  await notes.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notes.getByRole("button", { name: "Delete note" })).toBeVisible();
  // Disabling the clicked Save button drops focus; wait for the re-enabled
  // button (and the focus restore) before the close chord.
  await expect(notes.getByRole("button", { name: "Save", exact: true })).toBeEnabled();

  await page.keyboard.press("Control+w");
  await expect(page.getByTestId("notes-panel")).toHaveCount(0);
  await expect(
    page.getByTestId("review-panel").getByText(front),
  ).toBeVisible();
});

test("Ctrl+F opens Quick Find over Review and Escape returns to the card", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckId = await createDeck(request, `Quick Find shortcut deck ${stamp}`);
  const firstFront = `Quick Find shortcut A ${stamp}`;
  const secondFront = `Quick Find shortcut B ${stamp}`;
  await createCard(request, deckId, firstFront);
  await createCard(request, deckId, secondFront);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect
    .poll(
      async () =>
        (await review.getByText(firstFront).count()) +
        (await review.getByText(secondFront).count()),
    )
    .toBe(1);
  const shownFirst = (await review.getByText(firstFront).count()) === 1;
  const live = shownFirst ? firstFront : secondFront;
  const target = shownFirst ? secondFront : firstFront;

  await page.keyboard.press("Control+f");
  const window = page.getByTestId("quick-find-window");
  await expect(window).toBeVisible();
  await window.getByLabel("Find cards", { exact: true }).fill(target);
  await expect(window.getByTestId("quick-find-preview")).toContainText(target);

  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await expect(review.getByText(live)).toBeVisible();
});
