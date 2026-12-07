import { expect, test, type Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

async function seedNote(
  request: import("@playwright/test").APIRequestContext,
  front: string,
): Promise<{ noteId: string; deckName: string }> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `Recycle-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  const deck = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]?.preset_id },
  });
  expect(deck.ok()).toBeTruthy();
  const deckId = ((await deck.json()) as { deck_id: string }).deck_id;
  const note = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front, back: "Answer" },
    },
  });
  expect(note.ok()).toBeTruthy();
  return {
    noteId: ((await note.json()) as { note_id: string }).note_id,
    deckName,
  };
}

async function openBin(page: Page) {
  await page.goto("/");
  await openActivityPanel(page, "Recycle Bin", "Recycle Bin");
  return page.getByTestId("recycle-bin-panel");
}

async function deleteFromBrowse(page: Page, deckName: string) {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const search = browse.getByLabel("Search cards");
  await search.fill(`deck:${deckName}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(1);
  await browse.locator("tbody tr").first().click();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("browse-delete-dialog")).toBeVisible();
  await page.getByTestId("browse-delete-confirm").click();
  await expect(browse.locator("tbody tr")).toHaveCount(0);
}

test("deleted note moves to the bin and restores", async ({ page, request }) => {
  const { noteId, deckName } = await seedNote(request, "Restore from bin");
  await deleteFromBrowse(page, deckName);

  await openBin(page);
  const row = page.getByTestId(`recycle-row-note-${noteId}`);
  await expect(row).toBeVisible();
  await expect(row).toContainText("Restore from bin");
  await row.click();
  await page.getByTestId("recycle-bin-restore").click();
  await expect(row).toHaveCount(0);
  // Other specs share this worker's library, so the bin need not be empty
  // after this note leaves it; only this row's restore is asserted.

  const restored = await request.get(`/v1/notes/${noteId}`);
  expect(restored.ok()).toBeTruthy();
});

test("permanent delete removes the note and its history", async ({
  page,
  request,
}) => {
  const { noteId } = await seedNote(request, "Erase from bin");
  expect((await request.delete(`/v1/notes/${noteId}`)).status()).toBe(204);

  const bin = await openBin(page);
  const row = page.getByTestId(`recycle-row-note-${noteId}`);
  await expect(row).toBeVisible();
  await row.click();
  await page.getByTestId("recycle-bin-purge").click();
  await expect(page.getByTestId("recycle-bin-purge-dialog")).toBeVisible();
  await page.getByTestId("recycle-bin-purge-confirm").click();
  await expect(row).toHaveCount(0);
  expect((await request.get(`/v1/notes/${noteId}`)).status()).toBe(404);
});

test("empty removes every entry", async ({ page, request }) => {
  const first = await seedNote(request, "Empty one");
  const second = await seedNote(request, "Empty two");
  expect((await request.delete(`/v1/notes/${first.noteId}`)).status()).toBe(204);
  expect((await request.delete(`/v1/notes/${second.noteId}`)).status()).toBe(204);

  const bin = await openBin(page);
  await expect(page.getByTestId(`recycle-row-note-${first.noteId}`)).toBeVisible();
  await expect(page.getByTestId(`recycle-row-note-${second.noteId}`)).toBeVisible();
  await page.getByTestId("recycle-bin-empty").click();
  await expect(page.getByTestId("recycle-bin-empty-dialog")).toBeVisible();
  await page.getByTestId("recycle-bin-empty-confirm").click();
  await expect(bin.getByText("The Recycle Bin is empty.")).toBeVisible({
    timeout: 15_000,
  });
});
