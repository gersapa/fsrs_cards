import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test("the Browser shows and copies note GUIDs and card IDs", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const front = `Identifier card ${stamp}`;
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>;
  const noteResponse = await request.post("/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: decks[0]!.deck_id,
      fields: { front, back: "Identifier answer" },
    },
  });
  expect(noteResponse.ok()).toBeTruthy();
  const note = (await noteResponse.json()) as {
    guid: string;
    cards: Array<{ card_id: string }>;
  };
  const cardId = note.cards[0]!.card_id;

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`front:${stamp}`);
  await search.press("Enter");
  const row = browse.locator("tbody tr", { hasText: front });
  await expect(row).toBeVisible();

  // Both identifiers are available but hidden until the user adds them.
  await expect(
    browse.getByRole("columnheader", { name: "Note GUID" }),
  ).toHaveCount(0);
  await expect(
    browse.getByRole("columnheader", { name: "Card ID" }),
  ).toHaveCount(0);

  await browse
    .getByRole("columnheader", { name: "Sort Field" })
    .click({ button: "right" });
  const columnMenu = page.getByTestId("browse-column-menu");
  await columnMenu
    .getByRole("menuitemcheckbox", { name: "Note GUID" })
    .click();
  await columnMenu.getByRole("menuitemcheckbox", { name: "Card ID" }).click();
  await expect(
    browse.getByRole("columnheader", { name: "Note GUID" }),
  ).toBeVisible();
  await expect(
    browse.getByRole("columnheader", { name: "Card ID" }),
  ).toBeVisible();
  await expect(row.getByText(note.guid, { exact: true })).toBeVisible();
  await expect(row.getByText(cardId, { exact: true })).toBeVisible();

  // The row menu copies the note identity and the card identity.
  const menu = page.getByRole("menu", { name: "Card actions" });
  await row.click({ button: "right" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Copy note GUID" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(note.guid);
  await row.click({ button: "right" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Copy card ID" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(cardId);

  // Card info lists both values and offers a copy beside each.
  await row.click({ button: "right" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Card info" }).click();
  const info = page.getByRole("dialog", { name: "Card info" });
  await expect(info.getByText(note.guid, { exact: true })).toBeVisible();
  await expect(info.getByText(cardId, { exact: true })).toBeVisible();
  await info.getByRole("button", { name: "Copy Note GUID" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(note.guid);
});
