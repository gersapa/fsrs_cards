import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

test("the Decks overview shows the study widgets and review heatmap", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
    preset_id: string;
    name: string;
  }>;
  const deck = decks[0];
  expect(deck).toBeTruthy();

  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck!.deck_id,
      fields: { front: `Overview card ${Date.now()}`, back: "Answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  const cardId = ((await created.json()) as { cards: Array<{ card_id: string }> })
    .cards[0]?.card_id;
  expect(cardId).toBeTruthy();

  const started = await request.post(`${API}/v1/sessions`, {
    data: {
      mode: "normal",
      scope: {
        deck_ids: [deck!.deck_id],
        include_subdecks: true,
        include_new: true,
      },
      include_new: true,
      allow_ahead: false,
      start_ahead: false,
      ahead_horizon_days: 1,
      settings: { randomization_mode: "off" },
    },
  });
  expect(started.ok()).toBeTruthy();
  const sessionId = ((await started.json()) as {
    session: { session_id: string };
  }).session.session_id;

  const reviewed = await request.post(`${API}/v1/reviews`, {
    data: {
      session_id: sessionId,
      card_id: cardId,
      rating: 3,
      review_log_id: randomUUID(),
      duration_ms: 5000,
    },
  });
  expect(reviewed.ok()).toBeTruthy();

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Decks" })
    .click();

  // The Decks activity opens the primary sidebar and the deck window together.
  await expect(page.getByTestId("contextual-sidebar")).toBeVisible();
  const panel = page.getByTestId("overview-panel");
  await expect(panel).toBeVisible();

  const summary = page.getByTestId("overview-summary");
  await expect(summary.getByRole("heading", { name: "All Decks" })).toBeVisible();
  await expect(summary).toContainText("New:");
  await expect(summary).toContainText("Learning:");
  await expect(summary).toContainText("Review:");
  await expect(summary).toContainText("Mature:");
  await expect(summary).toContainText("Young:");
  await expect(summary).toContainText("Learned:");
  await expect(summary).toContainText("Unseen:");
  await expect(summary).toContainText("Total:");
  await expect(summary).toContainText("Done in:");
  await expect(summary).toContainText("on:");
  await expect(
    page.getByTestId("overview-panel").getByRole("button", { name: "Study Now" }),
  ).toBeVisible();

  const study = page.getByTestId("overview-study-stats");
  await expect(study).toContainText("Studied");
  await expect(study).toContainText(/cards? in .*\(\d+s\/card\)/);
  await expect(study).toContainText("New:");
  await expect(study).toContainText("Learn:");
  await expect(study).toContainText("Reviews:");
  await expect(study).toContainText("Due:");
  await expect(study).toContainText("Total:");
  await expect(study).toContainText("cards/minute");
  await expect(study).toContainText("Past Week");

  const heatmap = page.getByTestId("overview-heatmap");
  await expect(heatmap).toContainText("Daily average:");
  await expect(heatmap).toContainText("Days learned:");
  await expect(heatmap).toContainText("Longest streak:");
  await expect(heatmap).toContainText("Current streak:");
  await expect(
    heatmap.locator('[data-level="4"]').first(),
  ).toBeVisible();

  // Clicking a deck scopes the same Overview window to that deck.
  await page
    .locator(`[data-deck-name="${deck!.name}"] button[title]`)
    .first()
    .click();
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading", { name: deck!.name }),
  ).toBeVisible();
  await expect(
    page.getByTestId("overview-panel").getByRole("button", { name: "← All Decks" }),
  ).toBeVisible();

  // Returning to All Decks restores the collection title.
  await page
    .getByTestId("overview-panel")
    .getByRole("button", { name: "← All Decks" })
    .click();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading", { name: "All Decks" }),
  ).toBeVisible();
});
