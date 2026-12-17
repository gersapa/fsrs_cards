import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test("review card-actions menu exposes actions, tabs, and keyboard navigation", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    preset_id: string;
  }>;
  const deck = decks[0];
  expect(deck).toBeTruthy();
  const name = `Actions ${Date.now()}`;
  const created = await request.post(`/v1/decks`, {
    data: { name, preset_id: deck!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  const deckId = ((await created.json()) as { deck_id: string }).deck_id;

  const noteIds: string[] = [];
  const cardIds: string[] = [];
  const noteGuids: string[] = [];
  for (const front of ["First action card?", "Second action card?"]) {
    const note = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: "Answer" },
      },
    });
    expect(note.ok()).toBeTruthy();
    const created = (await note.json()) as {
      note_id: string;
      cards: Array<{ card_id: string }>;
    };
    noteIds.push(created.note_id);
    cardIds.push(created.cards[0]!.card_id);
    const detail = await request.get(`/v1/notes/${created.note_id}`);
    expect(detail.ok()).toBeTruthy();
    noteGuids.push(((await detail.json()) as { guid: string }).guid);
  }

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
  const sessionId = ((await started.json()) as { session: { session_id: string } })
    .session.session_id;

  try {
    await page.goto("/");
    await expect(page.getByTestId("welcome-panel")).toBeVisible();
    await openActivityPanel(page, "Review", "Review");
    const review = page.getByTestId("review-panel");
    await expect(review).toBeVisible();
    await expect(review.getByText("First action card?")).toBeVisible();

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    const menu = review.getByRole("dialog", { name: "Card actions" });
    for (const tab of ["Card", "Note", "Deck", "Media"]) {
      await expect(menu.getByRole("tab", { name: tab, exact: true })).toBeVisible();
    }

    // Copy card ID lives on the Card tab; Copy note GUID lives on the Note tab.
    await menu
      .getByRole("button", { name: "Copy card ID", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(cardIds[0]);
    await expect(menu).toHaveCount(0);
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await menu.getByRole("tab", { name: "Note", exact: true }).click();
    await menu
      .getByRole("button", { name: "Copy note GUID", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(noteGuids[0]);
    await expect(menu).toHaveCount(0);
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(menu).toBeVisible();

    // The Deck tab is reachable without scrolling through the Card actions.
    await menu.getByRole("tab", { name: "Deck", exact: true }).click();
    await expect(
      menu.getByRole("button", { name: "Options", exact: true }),
    ).toBeEnabled();

    await menu.getByRole("tab", { name: "Media", exact: true }).click();
    await expect(
      menu.getByRole("button", { name: "Replay audio", exact: true }),
    ).toBeDisabled();
    await expect(
      menu.getByRole("button", { name: "Record own voice", exact: true }),
    ).toBeDisabled();

    await menu.getByRole("tab", { name: "Card", exact: true }).click();
    await expect(
      menu.getByRole("button", { name: /Reschedule/ }),
    ).toBeDisabled();
    await expect(
      menu.getByRole("button", { name: /Set due date|Postpone/ }),
    ).toHaveCount(0);

    // Arrow keys follow the row schema: Up/Down move between rows and return
    // to the tab strip, Left/Right stays in the row, Space activates.
    // Undo is disabled for a new card, so the first Down lands on Bury card.
    await page.keyboard.press("ArrowDown");
    await expect(
      menu.getByRole("button", { name: "Bury card", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      menu.getByRole("button", { name: "Skip…", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(
      menu.getByRole("button", { name: "Bury card", exact: true }),
    ).toBeFocused();
    // Home returns to the tab strip, where Left/Right changes tabs.
    await page.keyboard.press("Home");
    await expect(
      menu.getByRole("tab", { name: "Card", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(
      menu.getByRole("tab", { name: "Note", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(
      menu.getByRole("button", { name: "Edit note", exact: true }),
    ).toBeFocused();
    // Space opens the Assistant sub-view; Space on Back returns to the list.
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowLeft");
    await expect(
      menu.getByRole("tab", { name: "Card", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await expect(
      menu.getByRole("button", { name: /^Delete card/ }),
    ).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(
      menu.getByRole("button", { name: "Assistant", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Space");
    await expect(
      menu.getByRole("button", { name: "Explain this card", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("End");
    await expect(
      menu.getByRole("button", { name: "Back", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Space");
    await expect(
      menu.getByRole("button", { name: "Bury card", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");

    // Flags live in the footer control, not in this menu.
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(menu.getByRole("button", { name: /^Flag / })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Importance, Retention, and note-type changes live in Card properties.
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(menu.getByRole("button", { name: /^Importance/ })).toHaveCount(0);
    await expect(menu.getByRole("button", { name: /^Retention/ })).toHaveCount(0);
    await menu.getByRole("tab", { name: "Note", exact: true }).click();
    await expect(
      menu.getByRole("button", { name: /Change note type/ }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Card info and previous card info live outside this menu; review history
    // stays available here and on Alt+H.
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(
      menu.getByRole("button", { name: "Card info", exact: true }),
    ).toHaveCount(0);
    await expect(
      menu.getByRole("button", { name: "Previous card info", exact: true }),
    ).toHaveCount(0);
    await expect(
      menu.getByRole("button", { name: /^Review history/ }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await menu.getByRole("tab", { name: "Note", exact: true }).click();
    await menu.getByRole("button", { name: "Mark note", exact: true }).click();
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await menu.getByRole("tab", { name: "Note", exact: true }).click();
    await expect(
      menu.getByRole("button", { name: "Unmark note", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await menu.getByRole("button", { name: "Bury card", exact: true }).click();
    await expect(review.getByText("Second action card?")).toBeVisible();
    await expect(review.getByText("First action card?")).toBeHidden();

    // Delete card removes only this card and advances the queue; the note stays.
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(
      menu.getByRole("button", { name: /^Delete card/ }),
    ).toBeVisible();
    await menu.getByRole("button", { name: /^Delete card/ }).click();
    await menu.getByRole("button", { name: /^Confirm delete card/ }).click();
    await expect(review.getByText("Second action card?")).toHaveCount(0);
    await expect(
      review.getByRole("button", { name: "End session" }),
    ).toHaveCount(0);
    // The deleted card was its note's only card, so the note went with it; the
    // note behind the buried card is untouched.
    expect((await request.get(`/v1/notes/${noteIds[1]}`)).status()).toBe(404);
    expect((await request.get(`/v1/notes/${noteIds[0]}`)).status()).toBe(200);
  } finally {
    await request.post(`/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});

test("card actions access keys are menu-scoped and follow availability", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const createdDeck = await request.post(`/v1/decks`, {
    data: { name: `Access keys ${stamp}`, preset_id: decks[0]!.preset_id },
  });
  expect(createdDeck.ok()).toBeTruthy();
  const deckId = ((await createdDeck.json()) as { deck_id: string }).deck_id;

  const fronts = [
    `Access first ${stamp}?`,
    `Access second ${stamp}?`,
    `Access third ${stamp}?`,
  ];
  const cardIds: string[] = [];
  for (const front of fronts) {
    const note = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: "Access answer" },
      },
    });
    expect(note.ok()).toBeTruthy();
    const createdNote = (await note.json()) as {
      cards: Array<{ card_id: string }>;
    };
    cardIds.push(createdNote.cards[0]!.card_id);
  }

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
  const sessionId = ((await started.json()) as { session: { session_id: string } })
    .session.session_id;

  try {
    await page.goto("/");
    await openActivityPanel(page, "Review", "Review");
    const review = page.getByTestId("review-panel");
    await expect(review.getByText(fronts[0]!)).toBeVisible();

    // M opens the menu; a new card has only Bury available, so only B is
    // underlined and R/U do nothing.
    await page.keyboard.press("m");
    const menu = review.getByRole("dialog", { name: "Card actions" });
    await expect(menu).toBeVisible();
    const bury = menu.getByRole("button", { name: "Bury card", exact: true });
    await expect(bury).toHaveAttribute("aria-keyshortcuts", "B");
    await expect(bury.locator('[data-mnemonic="bury"]')).toHaveText("B");
    await expect(
      menu.getByRole("button", { name: /^Undo grade/ }).locator("[data-mnemonic]"),
    ).toHaveCount(0);
    await expect(
      menu.getByRole("button", { name: /^Reschedule/ }).locator("[data-mnemonic]"),
    ).toHaveCount(0);
    await page.keyboard.press("r");
    await expect(menu).toBeVisible();
    await page.keyboard.press("u");
    await expect(menu).toBeVisible();

    // The Note tab has no access keys; B must not bury the note's card there.
    await menu.getByRole("tab", { name: "Note", exact: true }).click();
    await page.keyboard.press("b");
    await expect(menu).toBeVisible();
    await expect(review.getByText(fronts[0]!)).toBeVisible();
    await menu.getByRole("tab", { name: "Card", exact: true }).click();

    // B closes the menu and advances the queue.
    await page.keyboard.press("b");
    await expect(menu).toHaveCount(0);
    await expect(review.getByText(fronts[1]!)).toBeVisible();

    // Grade the second card, then U undoes it; the reopened menu has nothing
    // left to undo, so the letter and its underline are gone.
    await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.blur(),
    );
    await page.keyboard.press("Space");
    await expect(review.getByText("Access answer")).toBeVisible();
    await page.keyboard.press("Space");
    await expect
      .poll(async () => {
        const response = await request.get(`/v1/cards/${cardIds[1]}/history`);
        return ((await response.json()) as unknown[]).length;
      })
      .toBe(1);
    await expect(review.getByTestId("card-actions-trigger")).toBeEnabled();
    await page.keyboard.press("m");
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole("button", { name: /^Undo grade/ }).locator('[data-mnemonic="undo"]'),
    ).toHaveText("U");
    await page.keyboard.press("u");
    await expect(menu).toHaveCount(0);
    await expect
      .poll(async () => {
        const response = await request.get(`/v1/cards/${cardIds[1]}/history`);
        return ((await response.json()) as unknown[]).length;
      })
      .toBe(0);
    await expect(review.getByTestId("card-actions-trigger")).toBeEnabled();
    await page.keyboard.press("m");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("button", { name: /^Undo grade/ })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  } finally {
    await request.post(`/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});
