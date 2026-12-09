import { randomUUID } from "node:crypto";

import { expect, test } from "./fixtures/test";

import { openOverviewFromDecksMenu } from "./support/activity";
import { endAllSessions, raiseDailyLimits } from "./support/sessions";

let restoreLimits: (() => Promise<void>) | undefined;

test.afterEach(async () => {
  await restoreLimits?.();
  restoreLimits = undefined;
});


test("the Decks overview shows the study widgets and review heatmap", async ({
  page,
  request,
}) => {
  // Earlier serial tests may have consumed the default new-card allowance.
  restoreLimits = await raiseDailyLimits(request);
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    preset_id: string;
    name: string;
  }>;
  const deck = decks[0];
  expect(deck).toBeTruthy();

  const created = await request.post(`/v1/notes`, {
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

  const started = await request.post(`/v1/sessions`, {
    data: {
      scope: {
        deck_ids: [deck!.deck_id],
        include_subdecks: true,
        include_new: true,
      },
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

  const reviewed = await request.post(`/v1/reviews`, {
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
  await openOverviewFromDecksMenu(page);

  // The Decks activity shows its sidebar; its menu opens the Overview pane.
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
  const sidebar = page.getByTestId("contextual-sidebar");
  const deckRow = sidebar.locator(`[data-deck-name="${deck!.name}"]`);
  await deckRow.locator("button[title]").first().click();
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading", { name: deck!.name }),
  ).toBeVisible();
  await expect(
    page.getByTestId("overview-panel").getByRole("button", { name: "← All Decks" }),
  ).toBeVisible();
  await expect(deckRow).toHaveAttribute("data-selected", "true");

  // The All decks action clears the deck selection and returns the main
  // window to the whole-collection summary.
  await sidebar.getByTestId("decks-action-all").click();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading", { name: "All Decks" }),
  ).toBeVisible();
  await expect(deckRow).not.toHaveAttribute("data-selected", "true");

  // The Overview's small "← All Decks" shortcut does the same: it still
  // navigates back, and it also deselects the deck tree row.
  await deckRow.locator("button[title]").first().click();
  await expect(deckRow).toHaveAttribute("data-selected", "true");
  await page
    .getByTestId("overview-panel")
    .getByRole("button", { name: "← All Decks" })
    .click();
  await expect(
    page.getByTestId("overview-summary").getByRole("heading", { name: "All Decks" }),
  ).toBeVisible();
  await expect(deckRow).not.toHaveAttribute("data-selected", "true");

  // "Add" beside Study Now opens the Notes editor in the central workspace,
  // starting a new note in the deck the Overview is scoped to.
  await deckRow.locator("button[title]").first().click();
  await expect(
    page.getByTestId("overview-panel").getByRole("button", { name: "Add" }),
  ).toBeVisible();
  await page.getByTestId("overview-add").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expect(notes.getByLabel("Note deck")).toHaveValue(deck!.deck_id);

  // The header's Back arrow restores the Overview pane that Add replaced.
  await page.getByRole("button", { name: "Previous pane" }).click();
  await expect(page.getByTestId("overview-panel")).toBeVisible();
  await expect(notes).toHaveCount(0);

  // Other specs share this library; leave no active session behind for them.
  await request.post(`/v1/sessions/${sessionId}/end`, {
    data: { reason: "manual" },
  });
});

test("Space starts study after a sidebar row scopes the Overview", async ({
  page,
  request,
}) => {
  restoreLimits = await raiseDailyLimits(request);
  await endAllSessions(request);
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
  }>;
  const deck = decks[0];
  expect(deck).toBeTruthy();
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck!.deck_id,
      fields: { front: `Overview shortcut ${Date.now()}`, back: "Answer" },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  await expect(overview).toBeVisible();

  // The clicked row keeps DOM focus; the Overview takes it once the scoped
  // report is ready, so Space starts study instead of re-activating the row.
  const deckRow = page
    .getByTestId("contextual-sidebar")
    .locator(`[data-deck-name="${deck!.name}"]`);
  await deckRow.locator("button[title]").first().click();
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: deck!.name,
    }),
  ).toBeVisible();
  await expect(overview).toBeFocused();
  await page.keyboard.press("Space");

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(
    review
      .getByRole("button", { name: "Show answer" })
      .or(review.getByTestId("review-empty")),
  ).toBeVisible();
});

test("Space starts study after clicking All decks again", async ({
  page,
  request,
}) => {
  restoreLimits = await raiseDailyLimits(request);
  await endAllSessions(request);
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deck = decks[0];
  expect(deck).toBeTruthy();
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck!.deck_id,
      fields: { front: `Overview all decks ${Date.now()}`, back: "Answer" },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", {
      name: "All Decks",
    }),
  ).toBeVisible();

  // The scope is already All Decks, so this click changes no data; it must
  // still move focus into the pane for Space to start study.
  await page
    .getByTestId("contextual-sidebar")
    .getByTestId("decks-action-all")
    .click();
  await expect(overview).toBeFocused();
  await page.keyboard.press("Space");

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(
    review
      .getByRole("button", { name: "Show answer" })
      .or(review.getByTestId("review-empty")),
  ).toBeVisible();
});

test("Enter starts study from the active Overview pane", async ({
  page,
  request,
}) => {
  restoreLimits = await raiseDailyLimits(request);
  await endAllSessions(request);
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deck = decks[0];
  expect(deck).toBeTruthy();
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck!.deck_id,
      fields: { front: `Overview enter ${Date.now()}`, back: "Answer" },
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const overview = page.getByTestId("overview-panel");
  await expect(overview.getByTestId("overview-summary")).toBeVisible();
  await expect(
    overview.getByRole("button", { name: "Study Now" }),
  ).toBeEnabled();

  // The menu button keeps focus; Enter there would activate the menu instead.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Enter");

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await expect(
    review
      .getByRole("button", { name: "Show answer" })
      .or(review.getByTestId("review-empty")),
  ).toBeVisible();
});

test("a filtered overview's Add opens the full editor", async ({
  page,
  request,
}) => {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deck = decks[0];
  expect(deck).toBeTruthy();
  const tag = `filteradd${Date.now()}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck!.deck_id,
      fields: { front: `Filtered add ${tag}`, back: "Answer" },
      tags: [tag],
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openOverviewFromDecksMenu(page);
  const sidebar = page.getByTestId("contextual-sidebar");
  const tagsHeader = sidebar.getByTestId("deck-section-tags");
  if ((await tagsHeader.getAttribute("aria-expanded")) !== "true") {
    await tagsHeader.click();
  }
  await sidebar.locator(`[data-tag-path="${tag}"]`).click();

  const overview = page.getByTestId("overview-panel");
  await expect(
    overview.getByTestId("overview-summary").getByRole("heading", { name: tag }),
  ).toBeVisible();
  await expect(overview.getByTestId("overview-add")).toBeVisible();
  await overview.getByTestId("overview-add").click();

  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expect(notes.getByLabel("Note deck")).toBeVisible();
});
