import { expect, test } from "./fixtures/test";
import type { APIRequestContext } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  createDeck,
  endSession,
  startSession,
} from "./support/sessions";


async function createNote(
  request: APIRequestContext,
  deckId: string,
  noteType: string,
  front: string,
  back: string,
): Promise<{
  note_id: string;
  cards: Array<{ card_id: string; template: string; ordinal: number }>;
}> {
  const created = await request.post(`/v1/notes`, {
    data: { note_type: noteType, deck_id: deckId, fields: { front, back } },
  });
  expect(created.ok()).toBeTruthy();
  return (await created.json()) as {
    note_id: string;
    cards: Array<{ card_id: string; template: string; ordinal: number }>;
  };
}

async function cardFlag(
  request: APIRequestContext,
  cardId: string,
): Promise<number> {
  const response = await request.get(`/v1/cards/${cardId}/flag`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { flag: number }).flag;
}

test("the review flag button opens the palette and follows the keyboard", async ({
  page,
  request,
}) => {
  const deckId = await createDeck(request, `Flag review ${Date.now()}`);
  await createNote(
    request,
    deckId,
    "basic",
    "Flag review card?",
    "Flag review answer",
  );
  const sessionId = await startSession(request, deckId);

  try {
    await page.goto("/");
    const review = page.getByTestId("review-panel");
    await openActivityPanel(page, "Review", "Review");
    await expect(review).toBeVisible();

    const flag = review.getByTestId("flag-button");
    const palette = review.getByTestId("flag-palette");
    await expect(flag).toHaveAttribute("aria-label", "Flags: No flag");

    // Left click opens the palette; a color click writes and closes.
    await flag.click();
    await expect(palette).toBeVisible();
    await palette.getByRole("menuitemradio", { name: "Red" }).click();
    await expect(flag).toHaveAttribute("aria-label", "Flags: Red");
    await expect(review.locator('[title="Flagged: Red"]')).toBeVisible();

    // Right click clears the flag without opening the palette.
    await flag.click({ button: "right" });
    await expect(flag).toHaveAttribute("aria-label", "Flags: No flag");
    await expect(review.locator('[title^="Flagged:"]')).toHaveCount(0);
    await expect(palette).toHaveCount(0);

    // F opens on the stored flag; further F presses advance through the palette.
    await flag.focus();
    await page.keyboard.press("f");
    await expect(palette).toBeVisible();
    const noFlag = palette.getByRole("menuitemradio", { name: "No flag" });
    const red = palette.getByRole("menuitemradio", { name: "Red" });
    const orange = palette.getByRole("menuitemradio", { name: "Orange" });
    const white = palette.getByRole("menuitemradio", { name: "White" });
    await expect(noFlag).toBeFocused();
    await expect(noFlag).toHaveAttribute("aria-checked", "true");

    await page.keyboard.press("f");
    await expect(red).toBeFocused();
    await expect(red).toHaveAttribute("aria-checked", "true");
    await expect(palette).toBeVisible();

    // Arrows move focus and the checked choice together; Space commits.
    await page.keyboard.press("ArrowRight");
    await expect(orange).toBeFocused();
    await expect(orange).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press(" ");
    await expect(palette).toHaveCount(0);
    await expect(flag).toHaveAttribute("aria-label", "Flags: Orange");
    await expect(review.locator('[title="Flagged: Orange"] svg')).toBeVisible();

    // Right click clears again, so the next cycle starts at No flag.
    await flag.click({ button: "right" });
    await expect(flag).toHaveAttribute("aria-label", "Flags: No flag");

    // The cycle wraps White -> No flag -> Red without closing the palette.
    await page.keyboard.press("f");
    await expect(palette).toBeVisible();
    for (let index = 0; index < 6; index += 1) {
      await page.keyboard.press("f");
    }
    await expect(white).toBeFocused();
    await expect(white).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("f");
    await expect(noFlag).toBeFocused();
    await expect(noFlag).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("f");
    await expect(red).toBeFocused();
    await expect(red).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(flag).toHaveAttribute("aria-label", "Flags: Red");
    await expect(review.locator('[title="Flagged: Red"] svg')).toBeVisible();

    // Escape cancels an advanced choice without writing.
    await page.keyboard.press("f");
    await expect(palette).toBeVisible();
    await page.keyboard.press("f");
    await expect(orange).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(flag).toHaveAttribute("aria-label", "Flags: Red");
    await expect(flag).toBeFocused();

    await page.keyboard.press("ArrowDown");
    await expect(palette).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(flag).toBeFocused();
  } finally {
    await endSession(request, sessionId);
  }
});

test("the browser editor flags the selected card and follows the card type", async ({
  page,
  request,
}) => {
  const deckId = await createDeck(request, `Flag browser ${Date.now()}`);
  const stamp = `FlagBrowser${Date.now()}`;
  const note = await createNote(
    request,
    deckId,
    "basic_reversed",
    `${stamp} front`,
    `${stamp} back`,
  );
  const forward = note.cards.find((card) => card.template === "basic_forward");
  const reverse = note.cards.find((card) => card.template === "basic_reverse");
  expect(forward).toBeTruthy();
  expect(reverse).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`front:${stamp}`);
  await search.press("Enter");

  const reverseRow = browse.locator(`tr[data-card-id="${reverse!.card_id}"]`);
  await expect(reverseRow).toBeVisible();
  await reverseRow.click();

  const paneToggle = browse.getByTestId("browse-editor-toggle");
  if ((await paneToggle.getAttribute("aria-pressed")) !== "true") {
    await paneToggle.click();
  }
  const editor = browse.getByTestId("browser-edit-card");
  await expect(editor).toBeVisible();

  const cardType = editor.getByRole("combobox", {
    name: "Card type",
    exact: true,
  });
  await expect(cardType).toHaveValue("1");
  const flag = editor.getByTestId("flag-button");
  await expect(flag).toHaveAttribute("aria-label", "Flags: No flag");

  await flag.click();
  await editor
    .getByTestId("flag-palette")
    .getByRole("menuitemradio", { name: "Red" })
    .click();
  await expect(flag).toHaveAttribute("aria-label", "Flags: Red");
  expect(await cardFlag(request, reverse!.card_id)).toBe(1);
  expect(await cardFlag(request, forward!.card_id)).toBe(0);

  // Changing the preview moves the flag target to the other card.
  await cardType.selectOption("0");
  await expect(flag).toHaveAttribute("aria-label", "Flags: No flag");
  await flag.click();
  await editor
    .getByTestId("flag-palette")
    .getByRole("menuitemradio", { name: "Red" })
    .click();
  await expect(flag).toHaveAttribute("aria-label", "Flags: Red");
  expect(await cardFlag(request, forward!.card_id)).toBe(1);
  expect(await cardFlag(request, reverse!.card_id)).toBe(1);

  await cardType.selectOption("1");
  await expect(flag).toHaveAttribute("aria-label", "Flags: Red");

  // The floating window opens on the editor's current card, not the first one.
  await editor
    .getByRole("button", { name: "Open editor in a window" })
    .click();
  const floating = page.getByRole("dialog", { name: "Card editor window" });
  await expect(floating).toBeVisible();
  await expect(floating.getByTestId("flag-button")).toHaveAttribute(
    "aria-label",
    "Flags: Red",
  );
  await floating
    .getByRole("button", { name: "Close card editor window" })
    .click();
  await expect(floating).toHaveCount(0);
});

test("the full notes editor flags its first card", async ({ page, request }) => {
  const deckId = await createDeck(request, `Flag notes ${Date.now()}`);
  const stamp = `FlagNotes${Date.now()}`;
  const note = await createNote(
    request,
    deckId,
    "basic_reversed",
    `${stamp} front`,
    `${stamp} back`,
  );
  const forward = note.cards.find((card) => card.template === "basic_forward");
  expect(forward).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`front:${stamp}`);
  await search.press("Enter");

  const row = browse.locator(`tr[data-card-id="${forward!.card_id}"]`);
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  await page.getByText("Edit in Notes panel", { exact: true }).click();

  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  const flag = notes.getByTestId("flag-button");
  await expect(flag).toBeEnabled();
  await flag.click();
  await notes
    .getByTestId("flag-palette")
    .getByRole("menuitemradio", { name: "Red" })
    .click();
  await expect(flag).toHaveAttribute("aria-label", "Flags: Red");
  expect(await cardFlag(request, forward!.card_id)).toBe(1);
});
