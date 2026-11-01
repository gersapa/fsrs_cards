import { expect, test } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

test("review card-actions menu flags, marks, shows info, and buries", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
    preset_id: string;
  }>;
  const deck = decks[0];
  expect(deck).toBeTruthy();
  const name = `Actions ${Date.now()}`;
  const created = await request.post(`${API}/v1/decks`, {
    data: { name, preset_id: deck!.preset_id },
  });
  expect(created.ok()).toBeTruthy();
  const deckId = ((await created.json()) as { deck_id: string }).deck_id;

  for (const front of ["First action card?", "Second action card?"]) {
    const note = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: "Answer" },
      },
    });
    expect(note.ok()).toBeTruthy();
  }

  const started = await request.post(`${API}/v1/sessions`, {
    data: {
      mode: "normal",
      scope: { deck_ids: [deckId], include_new: true },
      include_new: true,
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
    await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
    const review = page.getByTestId("review-panel");
    await expect(review).toBeVisible();
    await expect(review.getByText("First action card?")).toBeVisible();

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(review.getByText("Card", { exact: true })).toBeVisible();
    await expect(review.getByText("Note", { exact: true })).toBeVisible();
    await review.getByRole("menuitem", { name: "Flag card", exact: true }).click();
    await review.getByRole("menuitem", { name: "Green", exact: true }).click();
    await expect(review.locator('[title="Flagged: Green"]')).toBeVisible();

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await review.getByRole("menuitem", { name: "Priority", exact: false }).click();
    await review.getByRole("menuitemradio", { name: /Very high/ }).click();
    await expect(review.getByText(/priority 5/)).toBeVisible();

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await review.getByRole("menuitem", { name: "Retention", exact: false }).click();
    await review.getByRole("menuitemradio", { name: "85%", exact: true }).click();
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(
      review.getByRole("menuitem", { name: "Retention", exact: false }),
    ).toContainText("85%");
    await page.keyboard.press("Escape");

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await review.getByRole("menuitem", { name: "Card info", exact: true }).click();
    await expect(review.getByRole("dialog", { name: "Card info" })).toBeVisible();
    await review.getByRole("button", { name: "Close", exact: true }).click();

    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await review.getByRole("menuitem", { name: "Mark note", exact: true }).click();
    await review.getByRole("button", { name: "Card actions", exact: true }).click();
    await expect(
      review.getByRole("menuitem", { name: "Unmark note", exact: true }),
    ).toBeVisible();

    await review.getByRole("menuitem", { name: "Bury card", exact: true }).click();
    await expect(review.getByText("Second action card?")).toBeVisible();
    await expect(review.getByText("First action card?")).toBeHidden();
  } finally {
    await request.post(`${API}/v1/sessions/${sessionId}/end`, {
      data: { reason: "manual" },
    });
  }
});
