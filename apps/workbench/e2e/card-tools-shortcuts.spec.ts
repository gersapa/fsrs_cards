import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { showReviewControls } from "./support/review";
import {
  createCard,
  createDeck,
  endSession,
  startSession,
} from "./support/sessions";

test("review shortcuts open and toggle the card tools", async ({
  page,
  request,
}) => {
  const deckId = await createDeck(request, `Tool keys ${Date.now()}`);
  const front = `Tool keys card ${Date.now()}`;
  await createCard(request, deckId, front);
  const sessionId = await startSession(request, deckId);

  try {
    await page.goto("/");
    const review = page.getByTestId("review-panel");
    await openActivityPanel(page, "Review", "Review");
    await expect(review).toBeVisible();
    await expect(review.getByText(front)).toBeVisible();

    // P opens properties on the resolved importance tier and toggles closed.
    await page.keyboard.press("p");
    const properties = page.getByTestId("card-properties-menu");
    await expect(properties).toBeVisible();
    await expect(
      properties.locator('[data-properties-row="importance"]:focus'),
    ).toHaveCount(1);
    await page.keyboard.press("p");
    await expect(properties).toHaveCount(0);
    await expect(review.getByTestId("card-properties-trigger")).toBeFocused();

    // M opens the full card menu and toggles closed.
    await page.keyboard.press("m");
    const actions = review.getByRole("dialog", { name: "Card actions" });
    await expect(actions).toBeVisible();
    await page.keyboard.press("m");
    await expect(actions).toHaveCount(0);
    await expect(review.getByTestId("card-actions-trigger")).toBeFocused();

    // F opens the flag palette; a second F advances it; Escape closes.
    await page.keyboard.press("f");
    const palette = review.getByTestId("flag-palette");
    await expect(palette).toBeVisible();
    await expect(
      palette.getByRole("menuitemradio", { name: "No flag" }),
    ).toBeFocused();
    await page.keyboard.press("f");
    await expect(palette).toBeVisible();
    await expect(
      palette.getByRole("menuitemradio", { name: "Red" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(review.getByTestId("flag-button")).toBeFocused();

    // Only one menu stays open: another shortcut switches to it, and a click
    // outside closes the open one.
    await page.keyboard.press("p");
    await expect(properties).toBeVisible();
    await expect(
      properties.locator('[data-properties-row="importance"]:focus'),
    ).toHaveCount(1);
    await page.keyboard.press("m");
    await expect(properties).toHaveCount(0);
    await expect(actions).toBeVisible();
    await page.keyboard.press("f");
    await expect(actions).toHaveCount(0);
    await expect(palette).toBeVisible();
    await page.keyboard.press("p");
    await expect(palette).toHaveCount(0);
    await expect(properties).toBeVisible();
    await review.getByText(front).click();
    await expect(properties).toHaveCount(0);

    await page.keyboard.press("f");
    await expect(palette).toBeVisible();
    await review.getByText(front).click();
    await expect(palette).toHaveCount(0);

    await page.keyboard.press("m");
    await expect(actions).toBeVisible();
    await review.getByText(front).click();
    await expect(actions).toHaveCount(0);

    // S toggles the card statistics panel.
    await showReviewControls(review);
    const stats = review.getByRole("button", { name: "Stats", exact: true });
    await page.keyboard.press("s");
    await expect(stats).toHaveAttribute("aria-pressed", "true");
    await expect(review.getByTestId("review-stats-sidebar")).toBeVisible();
    await expect(
      review.getByRole("heading", { name: "Memory", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("s");
    await expect(stats).toHaveAttribute("aria-pressed", "false");
  } finally {
    await endSession(request, sessionId);
  }
});

test("editor shortcuts use Alt while a field has focus", async ({
  page,
  request,
}) => {
  const deckId = await createDeck(request, `Editor keys ${Date.now()}`);
  const stamp = `EditorKeys${Date.now()}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front: `${stamp} front`, back: `${stamp} back` },
    },
  });
  expect(created.ok()).toBeTruthy();
  const note = (await created.json()) as {
    cards: Array<{ card_id: string }>;
  };

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await browse.getByLabel("Search cards").fill(`front:${stamp}`);
  await browse.getByLabel("Search cards").press("Enter");
  const row = browse.locator(`tr[data-card-id="${note.cards[0]!.card_id}"]`);
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  await page.getByText("Edit in Notes panel", { exact: true }).click();

  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();

  // Plain keys work from the editor chrome (focus not in a field).
  await notes.getByTestId("card-actions-trigger").focus();
  await page.keyboard.press("p");
  const properties = page.getByTestId("card-properties-menu");
  await expect(properties).toBeVisible();
  await page.keyboard.press("p");
  await expect(properties).toHaveCount(0);
  await expect(notes.getByTestId("card-properties-trigger")).toBeFocused();

  await page.keyboard.press("m");
  const actions = page.getByRole("dialog", { name: "Card actions" });
  await expect(actions).toBeVisible();
  await expect(actions.getByRole("tab", { name: "Card", exact: true })).toBeFocused();
  await page.keyboard.press("m");
  await expect(actions).toHaveCount(0);
  await expect(notes.getByTestId("card-actions-trigger")).toBeFocused();

  await page.keyboard.press("f");
  const palette = page.getByTestId("flag-palette");
  await expect(palette).toBeVisible();
  await page.keyboard.press("f");
  await expect(palette).toBeVisible();
  await expect(
    palette.getByRole("menuitemradio", { name: "Red" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);

  // S opens the card's facts and toggles them closed.
  const info = page.getByRole("dialog", { name: "Card info" });
  await page.keyboard.press("s");
  await expect(info).toBeVisible();
  await page.keyboard.press("s");
  await expect(info).toHaveCount(0);
  await expect(notes.getByTestId("card-actions-trigger")).toBeFocused();

  // Only one menu stays open: another shortcut switches, a click outside closes.
  await page.keyboard.press("p");
  await expect(properties).toBeVisible();
  await expect(
    properties.locator('[data-properties-row="importance"]:focus'),
  ).toHaveCount(1);
  await page.keyboard.press("m");
  await expect(properties).toHaveCount(0);
  await expect(actions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);
  await page.keyboard.press("p");
  await expect(properties).toBeVisible();
  await notes.getByRole("textbox", { name: /front/i }).click();
  await expect(properties).toHaveCount(0);

  // A focused field keeps plain letters; Alt reaches the same controls.
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.click();
  await front.press("p");
  await expect(properties).toHaveCount(0);
  await page.keyboard.press("Alt+p");
  await expect(properties).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(properties).toHaveCount(0);

  await page.keyboard.press("Alt+m");
  await expect(actions).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actions).toHaveCount(0);

  await page.keyboard.press("Alt+f");
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);

  await front.press("s");
  await expect(info).toHaveCount(0);
  await page.keyboard.press("Alt+s");
  await expect(info).toBeVisible();
  await page.keyboard.press("Alt+s");
  await expect(info).toHaveCount(0);
});
