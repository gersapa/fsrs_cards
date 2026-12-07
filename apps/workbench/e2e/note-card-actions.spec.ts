import { expect, test } from "./fixtures/test";
import type { APIRequestContext } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { createDeck } from "./support/sessions";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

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

async function cardBurial(
  request: APIRequestContext,
  cardId: string,
): Promise<boolean> {
  const response = await request.get(`/v1/cards/${cardId}/burial`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { buried: boolean }).buried;
}

async function cardSuspension(
  request: APIRequestContext,
  cardId: string,
): Promise<boolean> {
  const response = await request.get(`/v1/cards/${cardId}/suspension`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { suspended: boolean }).suspended;
}

async function noteGuid(
  request: APIRequestContext,
  noteId: string,
): Promise<string> {
  const response = await request.get(`/v1/notes/${noteId}`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { guid: string }).guid;
}

test("the browser editor footer exposes flag, properties, and card actions", async ({
  page,
  request,
}) => {
  const deckId = await createDeck(request, `Card actions ${Date.now()}`);
  const stamp = `CardActions${Date.now()}`;
  const note = await createNote(
    request,
    deckId,
    "basic_reversed",
    `${stamp} front`,
    `${stamp} back`,
  );
  const reverse = note.cards.find((card) => card.template === "basic_reverse");
  expect(reverse).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`front:${stamp}`);
  await search.press("Enter");

  const row = browse.locator(`tr[data-card-id="${reverse!.card_id}"]`);
  await expect(row).toBeVisible();
  await row.click();
  const paneToggle = browse.getByTestId("browse-editor-toggle");
  if ((await paneToggle.getAttribute("aria-pressed")) !== "true") {
    await paneToggle.click();
  }
  const editor = browse.getByTestId("browser-edit-card");
  await expect(editor).toBeVisible();

  // The footer trio: a flag glyph, the properties sliders, and the actions dots.
  const flag = editor.getByTestId("flag-button");
  const properties = editor.getByTestId("card-properties-trigger");
  const actions = editor.getByTestId("card-actions-trigger");
  await expect(flag).toBeVisible();
  await expect(flag.locator("svg")).toBeVisible();
  await expect(properties).toBeVisible();
  await expect(actions).toBeVisible();

  // The flag glyph opens the six-color palette from the footer.
  await flag.click();
  const palette = page.getByTestId("flag-palette");
  await expect(palette).toBeVisible();
  await palette.getByRole("menuitemradio", { name: "Green" }).click();
  await expect(flag).toHaveAttribute("aria-label", "Flags: Green");
  await flag.click({ button: "right" });
  await expect(flag).toHaveAttribute("aria-label", "Flags: No flag");

  // Card properties opens from its icon and Escape returns focus to it.
  await properties.click();
  await expect(page.getByTestId("card-properties-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card-properties-menu")).toHaveCount(0);
  await expect(properties).toBeFocused();

  // Card actions opens on Bury; arrows move through the enabled entries.
  await actions.click();
  const menu = page.getByTestId("card-actions-menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Bury card" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("menuitem", { name: "Suspend card" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(actions).toBeFocused();

  // Bury writes the card and the next opening offers Unbury.
  await actions.click();
  await menu.getByRole("menuitem", { name: "Bury card" }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(() => cardBurial(request, reverse!.card_id)).toBe(true);
  await actions.click();
  await menu.getByRole("menuitem", { name: "Unbury card" }).click();
  await expect.poll(() => cardBurial(request, reverse!.card_id)).toBe(false);

  // Suspend behaves the same way.
  await actions.click();
  await menu.getByRole("menuitem", { name: "Suspend card" }).click();
  await expect.poll(() => cardSuspension(request, reverse!.card_id)).toBe(true);
  await actions.click();
  await menu.getByRole("menuitem", { name: "Unsuspend card" }).click();
  await expect.poll(() => cardSuspension(request, reverse!.card_id)).toBe(false);

  // Reset asks for a second click on the same entry.
  await actions.click();
  await menu.getByRole("menuitem", { name: "Reset card to new" }).click();
  const confirmReset = menu.getByRole("menuitem", {
    name: "Confirm reset card",
  });
  await expect(confirmReset).toBeVisible();
  await expect(confirmReset).toBeFocused();
  await confirmReset.click();
  await expect(editor.getByTestId("note-notice")).toHaveText(
    "Card reset to new.",
  );

  // Card info is read-only and carries both identifiers.
  await actions.click();
  await menu.getByRole("menuitem", { name: "Card info…" }).click();
  const info = editor.getByTestId("note-card-info");
  await expect(info).toBeVisible();
  await expect(info).toContainText(reverse!.card_id);
  await expect(info).toContainText("Note GUID");
  await info.getByRole("button", { name: "Close card info" }).click();
  await expect(info).toHaveCount(0);

  // Copying the note GUID reaches the clipboard.
  const guid = await noteGuid(request, note.note_id);
  await actions.click();
  await menu.getByRole("menuitem", { name: "Copy note GUID" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(guid);

  // Deleting from the menu also asks twice; Escape backs out before then.
  await actions.click();
  await menu.getByRole("menuitem", { name: "Delete note…" }).click();
  await expect(
    menu.getByRole("menuitem", { name: "Confirm delete note" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(actions).toBeFocused();
});

test("the full notes editor uses the same footer trio", async ({
  page,
  request,
}) => {
  const deckId = await createDeck(request, `Card actions notes ${Date.now()}`);
  const stamp = `CardActionsNotes${Date.now()}`;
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
  const properties = notes.getByTestId("card-properties-trigger");
  const actions = notes.getByTestId("card-actions-trigger");
  await expect(flag).toBeVisible();
  await expect(flag.locator("svg")).toBeVisible();
  await expect(properties).toBeVisible();
  await expect(actions).toBeVisible();

  await properties.click();
  await expect(page.getByTestId("card-properties-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card-properties-menu")).toHaveCount(0);

  await actions.click();
  const menu = page.getByTestId("card-actions-menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Suspend card" }).click();
  await expect.poll(() => cardSuspension(request, forward!.card_id)).toBe(true);
  await actions.click();
  await menu.getByRole("menuitem", { name: "Unsuspend card" }).click();
  await expect.poll(() => cardSuspension(request, forward!.card_id)).toBe(false);

  // The flag still opens from the footer control.
  await flag.click();
  await page
    .getByTestId("flag-palette")
    .getByRole("menuitemradio", { name: "Red" })
    .click();
  await expect(flag).toHaveAttribute("aria-label", "Flags: Red");
  const flagResponse = await request.get(
    `/v1/cards/${forward!.card_id}/flag`,
  );
  expect(((await flagResponse.json()) as { flag: number }).flag).toBe(1);
});
