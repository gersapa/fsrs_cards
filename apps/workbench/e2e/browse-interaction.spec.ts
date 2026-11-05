import { expect, test, type Page } from "@playwright/test";

import { openActivityPanel } from "./support/activity";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

interface SeededNote {
  noteId: string;
  cardId: string;
}

/**
 * One deck with four basic notes, addressed by a unique deck path so the table
 * always contains exactly these rows.
 */
async function seed(
  request: import("@playwright/test").APIRequestContext,
): Promise<{ deckName: string; notes: SeededNote[] }> {
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `Interaction-${Date.now()}`;
  const deckResponse = await request.post(`${API}/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]?.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deckId = ((await deckResponse.json()) as { deck_id: string }).deck_id;

  const notes: SeededNote[] = [];
  for (const letter of ["A", "B", "C", "D"]) {
    const response = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front: `${deckName} ${letter}`, back: `Answer ${letter}` },
      },
    });
    expect(response.ok()).toBeTruthy();
    const note = (await response.json()) as {
      note_id: string;
      cards: Array<{ card_id: string }>;
    };
    notes.push({ noteId: note.note_id, cardId: note.cards[0]!.card_id });
  }
  return { deckName, notes };
}

async function openBrowse(page: Page, deckName: string) {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const search = browse.getByLabel("Search cards");
  await search.fill(`deck:${deckName}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(4);
  return browse;
}

const selectionText = (page: Page) =>
  page.getByTestId("browse-selection").locator("span").first();

/** The one-active-session rule would otherwise leak into later specs. */
async function endAllSessions(
  request: import("@playwright/test").APIRequestContext,
): Promise<void> {
  const response = await request.get(`${API}/v1/sessions?limit=200`);
  if (!response.ok()) {
    return;
  }
  const sessions = (await response.json()) as Array<{
    session_id: string;
    status: string;
  }>;
  for (const session of sessions) {
    if (session.status === "active" || session.status === "paused") {
      await request.post(`${API}/v1/sessions/${session.session_id}/end`, {
        data: { reason: "manual" },
      });
    }
  }
}

test("the table navigates, extends, and selects rows from the keyboard", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");

  await rows.nth(0).click();
  await expect(rows.nth(0)).toHaveAttribute("tabindex", "0");
  for (const index of [1, 2, 3]) {
    await expect(rows.nth(index)).toHaveAttribute("tabindex", "-1");
  }

  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(selectionText(page)).toContainText("1 of 4");

  await page.keyboard.press("Shift+ArrowDown");
  await expect(rows.nth(2)).toBeFocused();
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(selectionText(page)).toContainText("2 of 4");

  await page.keyboard.press("Control+ArrowDown");
  await expect(rows.nth(3)).toBeFocused();
  await expect(selectionText(page)).toContainText("2 of 4");

  await page.keyboard.press("Home");
  await expect(rows.nth(0)).toBeFocused();
  await expect(selectionText(page)).toContainText("1 of 4");

  await page.keyboard.press("End");
  await expect(rows.nth(3)).toBeFocused();
  await expect(selectionText(page)).toContainText("1 of 4");

  await page.keyboard.press("Control+a");
  await expect(selectionText(page)).toContainText("4 of 4");

  await page.keyboard.press("Escape");
  await expect(selectionText(page)).toContainText("0 of 4");
  await expect(rows.nth(3)).toBeFocused();

  await page.keyboard.press(" ");
  await expect(selectionText(page)).toContainText("1 of 4");
  await expect(rows.nth(3)).toHaveAttribute("aria-selected", "true");
});

test("ctrl-click and shift-click select separated rows and ranges", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");

  await rows.nth(0).click();
  await rows.nth(2).click({ modifiers: ["Control"] });
  await expect(rows.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "false");
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(selectionText(page)).toContainText("2 of 4");

  await rows.nth(0).click({ modifiers: ["Control"] });
  await expect(rows.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(selectionText(page)).toContainText("1 of 4");

  await page.keyboard.press("Escape");
  await rows.nth(0).click();
  await rows.nth(2).click({ modifiers: ["Shift"] });
  await expect(selectionText(page)).toContainText("3 of 4");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
});

test("the right-click menu acts on the selection", async ({ page, request }) => {
  const { deckName, notes } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");
  const menu = page.getByRole("menu", { name: "Card actions" });

  // Right-clicking an unselected row selects it and opens the menu.
  await rows.nth(1).click({ button: "right" });
  await expect(menu).toBeVisible();
  await expect(selectionText(page)).toContainText("1 of 4");
  await expect(menu.getByRole("menuitem", { name: "Edit note" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Suspend", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Bury", exact: true })).toBeVisible();

  await menu.getByRole("menuitem", { name: "Flag", exact: true }).click();
  const blue = menu.getByRole("menuitemradio", { name: "Blue", exact: true });
  await expect(blue).toBeVisible();
  await blue.click();
  await expect(page.getByText("Flag set on 1 card.")).toBeVisible();
  const flag = (await (
    await request.get(`${API}/v1/cards/${notes[1]!.cardId}/flag`)
  ).json()) as { flag: number };
  expect(flag.flag).toBe(4);

  // A right-click inside the selection keeps it, and the action covers it.
  await page.keyboard.press("Escape");
  await rows.nth(0).click();
  await rows.nth(2).click({ modifiers: ["Control"] });
  await rows.nth(2).click({ button: "right" });
  await expect(selectionText(page)).toContainText("2 of 4");
  await menu.getByRole("menuitem", { name: "Suspend", exact: true }).click();
  await expect(page.getByText("2 cards updated.")).toBeVisible();
  for (const index of [0, 2]) {
    const suspension = (await (
      await request.get(`${API}/v1/cards/${notes[index]!.cardId}/suspension`)
    ).json()) as { suspended: boolean };
    expect(suspension.suspended).toBe(true);
  }

  // Outside clicks close the menu.
  await rows.nth(1).click({ button: "right" });
  await expect(menu).toBeVisible();
  await browse.getByLabel("Search cards").click();
  await expect(menu).toHaveCount(0);
});

test("Review set now studies the selection as a filtered set", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");
  const menu = page.getByRole("menu", { name: "Card actions" });

  try {
    await rows.nth(0).click();
    await rows.nth(1).click({ modifiers: ["Control"] });
    await rows.nth(1).click({ button: "right" });
    await expect(selectionText(page)).toContainText("2 of 4");
    await menu.getByRole("menuitem", { name: "Review set now" }).click();

    // Starting the set focuses Review and serves the two selected cards.
    const review = page.getByTestId("review-panel");
    await expect(review).toBeVisible();
    await expect(review.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(review.getByText(/2 remaining/)).toBeVisible();
    await expect(
      review.getByText(new RegExp(`${deckName} [A-D]`)).first(),
    ).toBeVisible();
  } finally {
    await endAllSessions(request);
  }
});

test("the row menu opens and closes from the keyboard", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");
  const menu = page.getByRole("menu", { name: "Card actions" });

  await rows.nth(0).click();
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Review set now" }),
  ).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Edit note" })).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("menuitem", { name: "Edit in Notes panel" }),
  ).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(rows.nth(0)).toBeFocused();
});

test("the menu marks, copies, resets, and shows card info", async ({
  page,
  request,
}) => {
  const { deckName, notes } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");
  const menu = page.getByRole("menu", { name: "Card actions" });

  // Mark the first note.
  await rows.nth(0).click();
  await rows.nth(0).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Mark notes" }).click();
  await expect(page.getByText("Marked 1 note.")).toBeVisible();
  const marked = (await (
    await request.get(`${API}/v1/notes/${notes[0]!.noteId}`)
  ).json()) as { tags: string[] };
  expect(marked.tags).toContain("marked");

  // Card info is read-only and closes.
  await rows.nth(0).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Card info" }).click();
  const info = page.getByRole("dialog", { name: "Card info" });
  await expect(info).toBeVisible();
  await expect(info).toContainText("New");
  await info.getByRole("button", { name: "Close", exact: true }).click();
  await expect(info).toHaveCount(0);

  // Create copy adds one note in the same deck.
  await rows.nth(1).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Create copy" }).click();
  await expect(page.getByText("Note copied.")).toBeVisible();

  // Reset confirms and clears the card's scheduling.
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("Reset 1 card");
    void dialog.accept();
  });
  await rows.nth(0).click();
  await rows.nth(0).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Reset cards…" }).click();
  await expect(page.getByText("1 card reset.")).toBeVisible();
});
