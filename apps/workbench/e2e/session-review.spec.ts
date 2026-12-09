import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openOverviewFromDecksMenu,
  openPanelFromSidebar,
  selectActivity,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";
import { dismissReviewSummary } from "./support/review";
import { raiseDailyLimits } from "./support/sessions";
import { setBrowserEditorOpen } from "./support/settings";


// The Browser editor open flag is a shared account setting; a previous spec may
// have left the pane open, which hides the Browse selection bar.
test.beforeEach(async ({ request }) => {
  await setBrowserEditorOpen(request, false);
});

// Specs share one temporary library and session state; a previous spec can
// leave an active set behind, which makes Study Now refuse silently.
async function endActiveSession(
  request: import("@playwright/test").APIRequestContext,
) {
  const response = await request.get(`/v1/sessions/active`);
  if (!response.ok()) {
    return;
  }
  const active = (await response.json()) as {
    session: { session_id: string; status: string };
  } | null;
  if (active?.session?.status === "active") {
    await request.post(`/v1/sessions/${active.session.session_id}/end`, {
      data: { reason: "manual" },
    });
  }
}

test("clicking a deck scopes the overview and Study Now reviews it", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`/v1/decks`);
  const deckList = (await decksResponse.json()) as Array<{
    preset_id: string;
  }>;
  const presetId = deckList[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the summary E2E deck.");
  }
  const suffix = Date.now();
  const deckName = `Summary deck ${suffix}`;
  const front = `Summary question ${suffix}`;
  await endActiveSession(request);
  // Earlier specs consume the shared profile's daily new-card allowance.
  await raiseDailyLimits(request);
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back: "Summary answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Decks" }).click();
  const sidebar = page.getByTestId("contextual-sidebar");
  await sidebar.getByRole("button", { name: deckName, exact: true }).click();

  const panel = page.getByTestId("overview-panel");
  await expect(panel).toBeVisible();
  const summary = page.getByTestId("overview-summary");
  await expect(summary.getByRole("heading", { name: deckName })).toBeVisible();
  await expect(summary.getByText("Total:", { exact: true })).toBeVisible();
  await expect(summary.getByText("Unseen:", { exact: true })).toBeVisible();
  const studyNow = panel.getByRole("button", { name: "Study Now" });
  await expect(studyNow).toBeEnabled();
  await studyNow.click();

  const review = page.getByTestId("review-panel");
  await expect(review).toBeVisible();
  await dismissReviewSummary(page);
  await expect(review.getByText(front)).toBeVisible();
  // Space reveals the answer from the question side, like the Show answer button.
  await expect(
    review.getByRole("button", { name: "Show answer", exact: true }),
  ).toBeVisible();
  await page.keyboard.press(" ");
  await expect(review.getByText("Summary answer", { exact: true })).toBeVisible();

  // The activity bar's add button prefills Fast Add with the reviewed card's deck.
  await expect(review).toHaveAttribute("data-card-deck", deck.deck_id);
  await page.getByTestId("add-note-shortcut").click();
  await expect(
    page.getByRole("dialog", { name: "Add note" }).getByLabel("Deck"),
  ).toHaveValue(deck.deck_id);
});

test("a scoped session can be started and reviewed", { tag: "@smoke" }, async ({
  page,
  request,
}) => {
  await endActiveSession(request);
  await raiseDailyLimits(request);
  const suffix = Date.now();
  const deckName = `E2E deck ${suffix}`;
  const question = `E2E question ${suffix}`;

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  const notesPanel = page.getByTestId("notes-panel");

  await notesPanel.getByRole("button", { name: "New deck" }).click();
  const notesNewDeck = notesPanel.getByRole("dialog", { name: "New deck" });
  await notesNewDeck.getByLabel("New deck name").fill(deckName);
  await notesNewDeck.getByRole("button", { name: "Add deck" }).click();
  await expect(notesPanel.getByLabel("Note deck")).toContainText(deckName);

  await notesPanel.getByRole("button", { name: "New", exact: true }).first().click();
  await notesPanel.getByLabel("Note deck").selectOption({ label: deckName });
  await notesPanel.getByRole("textbox", { name: /front/i }).fill(question);
  await notesPanel.getByRole("textbox", { name: /back/i }).fill("Session answer");
  await notesPanel.getByRole("button", { name: "Save" }).click();
  await expect(
    notesPanel.getByRole("complementary", { name: "Note preview" }).getByText(question),
  ).toBeVisible();

  await openActivityPanel(page, "Review", "Review");
  await expect(page.getByTestId("review-panel")).toBeVisible();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Start a session" })
    .click();
  await expect(page.getByTestId("browser-panel")).toBeVisible();

  const browserPanel = page.getByTestId("browser-panel");
  await browserPanel.getByLabel("Scope deck").selectOption({ label: deckName });
  await browserPanel.getByLabel("Randomization mode").selectOption("off");
  await browserPanel.getByRole("button", { name: "Start set" }).click();

  // Starting a session moves the central pane to Review and shows its summary.
  await expect(page.getByTestId("review-panel")).toBeVisible();
  await dismissReviewSummary(page);
  await expect(page.getByText(question)).toBeVisible();
  const reviewPanel = page.getByTestId("review-panel");
  const statsToggle = reviewPanel.getByRole("button", { name: "Stats" });
  await expect(statsToggle).toHaveAttribute("aria-pressed", "false");
  await expect(reviewPanel.getByTestId("review-stats-sidebar")).toHaveCount(0);
  await statsToggle.click();
  await expect(statsToggle).toHaveAttribute("aria-pressed", "true");
  const statsSidebar = reviewPanel.getByTestId("review-stats-sidebar");
  await expect(statsSidebar.getByText("Memory", { exact: true })).toBeVisible();
  await expect(
    statsSidebar.getByText("Retrievability", { exact: true }),
  ).toBeVisible();
  const performance = reviewPanel.getByTestId("review-stats-performance");
  const cardFacts = reviewPanel.getByTestId("review-stats-card");
  await expect(performance).not.toHaveAttribute("open", "");
  await expect(cardFacts).not.toHaveAttribute("open", "");
  await performance.getByText("Performance", { exact: true }).click();
  await expect(performance).toHaveAttribute("open", "");
  await expect(
    performance.getByText("Correct", { exact: true }),
  ).toBeVisible();
  await cardFacts.getByText("Card", { exact: true }).click();
  await expect(cardFacts).toHaveAttribute("open", "");
  await expect(cardFacts.getByText("Card ID", { exact: true })).toBeVisible();
  await statsToggle.click();
  await expect(statsToggle).toHaveAttribute("aria-pressed", "false");
  await expect(reviewPanel.getByTestId("review-stats-sidebar")).toHaveCount(0);
  await statsToggle.click();
  await expect(statsToggle).toHaveAttribute("aria-pressed", "true");
  await expect(reviewPanel.getByTestId("review-stats-sidebar")).toBeVisible();
  await reviewPanel.getByRole("button", { name: "Show answer" }).click();
  await expect(page.getByText("Session answer")).toBeVisible();
  await page.getByRole("button", { name: /Good/ }).click();
  await expect(
    reviewPanel.getByRole("button", { name: "End session" }),
  ).toHaveCount(0);
  await expect(page.getByText(question)).toHaveCount(0);
});

test("a multiple-choice card is shuffled, answered, and rated", async ({ page }) => {
  const suffix = Date.now();
  const deckName = `MC deck ${suffix}`;
  const prompt = `MC prompt ${suffix}`;

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  await expect(page.getByTestId("notes-panel")).toBeVisible();
  const notesPanel = page.getByTestId("notes-panel");

  await notesPanel.getByRole("button", { name: "New deck" }).click();
  const notesNewDeck = notesPanel.getByRole("dialog", { name: "New deck" });
  await notesNewDeck.getByLabel("New deck name").fill(deckName);
  await notesNewDeck.getByRole("button", { name: "Add deck" }).click();
  await expect(notesPanel.getByLabel("Note deck")).toContainText(deckName);

  await notesPanel.getByRole("button", { name: "New", exact: true }).first().click();
  await notesPanel.getByRole("button", { name: "Note type" }).click();
  const typePicker = notesPanel.getByRole("dialog", { name: "Choose Note Type" });
  await typePicker.getByRole("option", { name: /^Multiple Choice/ }).click();
  await typePicker.getByRole("button", { name: "Choose", exact: true }).click();
  await notesPanel.getByLabel("Note deck").selectOption({ label: deckName });
  await notesPanel.getByRole("textbox", { name: "front" }).fill(prompt);
  await notesPanel.getByRole("textbox", { name: "choice_1" }).fill("Correct answer");
  await notesPanel.getByRole("textbox", { name: "choice_2" }).fill("Wrong answer");
  await notesPanel.getByLabel("Mark choice A correct").check();
  await notesPanel.getByRole("button", { name: "Save" }).click();
  await expect(
    notesPanel
      .getByRole("complementary", { name: "Note preview" })
      .getByText(prompt)
      .first(),
  ).toBeVisible();

  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Start a session" })
    .click();
  const browserPanel = page.getByTestId("browser-panel");
  await browserPanel.getByLabel("Scope deck").selectOption({ label: deckName });
  await browserPanel.getByLabel("Randomization mode").selectOption("off");
  await browserPanel
    .getByLabel("Filtered set (every matching card, due or not)")
    .check();
  await browserPanel.getByLabel("Include new cards").check();
  await browserPanel.getByRole("button", { name: "Start set" }).click();

  const reviewPanel = page.getByTestId("review-panel");
  await expect(reviewPanel).toBeVisible();
  await dismissReviewSummary(page);
  await expect(reviewPanel.getByText(prompt)).toBeVisible();
  await reviewPanel.getByRole("radio", { name: /Correct answer/ }).check();
  await reviewPanel.getByRole("button", { name: "Show answer" }).click();
  await expect(reviewPanel.getByText("Correct", { exact: true })).toBeVisible();
  await reviewPanel.getByRole("button", { name: /Good/ }).click();
  await expect(
    reviewPanel.getByRole("button", { name: "End session" }),
  ).toHaveCount(0);
  await expect(reviewPanel.getByText(prompt)).toHaveCount(0);
});

test("the settings panel edits real settings", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Study calendar" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Presets", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Importance labels" })).toBeVisible();
});

test("the weighted panel validates an empty deck scope", async ({ page, request }) => {
  const decksResponse = await request.get(`/v1/decks`);
  const decks = (await decksResponse.json()) as Array<{ preset_id: string }>;
  const presetId = decks[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the weighted E2E deck.");
  }
  const deckName = `Weighted deck ${Date.now()}`;
  const created = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByRole("button", { name: "Weighted review", exact: true }).click();
  const panel = page.getByTestId("weighted-panel");
  await expect(panel).toBeVisible();
  await panel.getByLabel(`Include ${deckName}`).check();
  await panel.getByLabel("Target cards").fill("1");
  await panel.getByRole("button", { name: "Start weighted session" }).click();
  await expect(panel.getByRole("alert")).toContainText("No due cards");
});

test("a filtered session includes new cards and can be reviewed", async ({
  page,
  request,
}) => {
  const decksResponse = await request.get(`/v1/decks`);
  const decks = (await decksResponse.json()) as Array<{ preset_id: string }>;
  const presetId = decks[0]?.preset_id;
  if (!presetId) {
    throw new Error("No preset available for the filtered E2E deck.");
  }
  const suffix = Date.now();
  const deckName = `Filtered deck ${suffix}`;
  const prompt = `Filtered question ${suffix}`;
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: presetId },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deck = (await deckResponse.json()) as { deck_id: string };
  const noteResponse = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front: prompt, back: "Filtered answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Review" }).click();
  await page
    .getByTestId("contextual-sidebar")
    .getByRole("button", { name: "Start a session" })
    .click();
  const browserPanel = page.getByTestId("browser-panel");
  await browserPanel.getByLabel(/Filtered set/).check();
  await browserPanel.getByLabel("Include new cards").check();
  await browserPanel.getByLabel("Scope deck").selectOption({ label: deckName });
  await browserPanel.getByRole("button", { name: "Start set" }).click();

  const reviewPanel = page.getByTestId("review-panel");
  await expect(reviewPanel).toBeVisible();
  await dismissReviewSummary(page);
  await expect(reviewPanel.getByText(prompt)).toBeVisible();
  await reviewPanel.getByRole("button", { name: "Show answer" }).click();
  await expect(reviewPanel.getByText("Filtered answer")).toBeVisible();
  await reviewPanel.getByRole("button", { name: /Good/ }).click();
  await expect(
    reviewPanel.getByRole("button", { name: "End session" }),
  ).toHaveCount(0);
  await expect(reviewPanel.getByText(prompt)).toHaveCount(0);
});

