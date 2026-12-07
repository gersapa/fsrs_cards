import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";


test("review card-actions menu flags, marks, shows info, and buries", async ({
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
  for (const front of ["First action card?", "Second action card?"]) {
    const note = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: "Answer" },
      },
    });
    expect(note.ok()).toBeTruthy();
    noteIds.push(((await note.json()) as { note_id: string }).note_id);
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

    // Arrow keys move through entries and switch tabs; Space runs the
    // focused entry. The menu opened on the Card tab, so Down enters the list.
    await page.keyboard.press("ArrowDown");
    await expect(
      menu.getByRole("button", { name: "Flag Red", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      menu.getByRole("button", { name: "Flag Orange", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(
      menu.getByRole("button", { name: "Flag Red", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(
      menu.getByRole("tab", { name: "Note", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      menu.getByRole("button", { name: "Edit note", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(
      menu.getByRole("tab", { name: "Card", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      menu.getByRole("button", { name: "Flag Red", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Space");
    await expect(review.locator('[title="Flagged: Red"]')).toBeVisible();
    await review.getByRole("button", { name: "Card actions", exact: true }).click();

    await review.getByRole("button", { name: "Flag Green", exact: true }).click();
    await expect(review.locator('[title="Flagged: Green"]')).toBeVisible();

    // White is a flag color; clicking the active flag again clears it.
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await review.getByRole("button", { name: "Flag White", exact: true }).click();
    await expect(review.locator('[title="Flagged: White"]')).toBeVisible();
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await review.getByRole("button", { name: "Flag White", exact: true }).click();
    await expect(review.locator('[title^="Flagged:"]')).toHaveCount(0);

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await menu.getByRole("button", { name: /^Importance/ }).click();
    await menu.getByRole("radio", { name: /Vital/ }).click();
    await expect(review.getByText(/Importance: Vital/)).toBeVisible();

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await menu.getByRole("button", { name: /^Retention/ }).click();
    await menu.getByRole("radio", { name: "85%", exact: true }).click();
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(
      menu.getByRole("button", { name: /^Retention/ }),
    ).toContainText("85%");
    await page.keyboard.press("Escape");

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await menu.getByRole("button", { name: "Card info", exact: true }).click();
    await expect(review.getByRole("dialog", { name: "Card info" })).toBeVisible();
    await review.getByRole("button", { name: "Close", exact: true }).click();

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
