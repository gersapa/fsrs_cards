import { expect, test } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

async function seed(request: import("@playwright/test").APIRequestContext) {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `Probe-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  const deck = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]?.preset_id },
  });
  expect(deck.ok()).toBeTruthy();
  const deckId = ((await deck.json()) as { deck_id: string }).deck_id;
  const note = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front: "Dialog probe", back: "Answer" },
    },
  });
  expect(note.ok()).toBeTruthy();
  return deckName;
}

async function openBrowseWithRow(
  page: import("@playwright/test").Page,
  deckName: string,
) {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  // The first spec in a worker may load the panel chunk while Vite is cold.
  await expect(browse).toBeVisible({ timeout: 15_000 });
  const search = browse.getByLabel("Search cards");
  await search.fill(`deck:${deckName}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(1);
  return browse;
}

async function activeId(page: import("@playwright/test").Page) {
  return await page.evaluate(
    () =>
      (document.activeElement as HTMLElement | null)?.getAttribute(
        "data-testid",
      ) ?? document.activeElement?.tagName ?? null,
  );
}

test("keyboard-opened delete dialog: arrows select, Enter executes", async ({
  page,
  request,
}) => {
  const deckName = await seed(request);
  const browse = await openBrowseWithRow(page, deckName);
  await browse.locator("tbody tr").first().click();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("browse-delete-dialog")).toBeVisible();
  expect(await activeId(page)).toBe("browse-delete-cancel");
  await page.keyboard.press("ArrowRight");
  expect(await activeId(page)).toBe("browse-delete-confirm");
  await page.keyboard.press("ArrowLeft");
  expect(await activeId(page)).toBe("browse-delete-cancel");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("browse-delete-dialog")).toHaveCount(0);
  await expect(browse.locator("tbody tr")).toHaveCount(0);
});

test("context-menu-opened delete dialog keeps focus inside", async ({
  page,
  request,
}) => {
  const deckName = await seed(request);
  const browse = await openBrowseWithRow(page, deckName);
  const row = browse.locator("tbody tr").first();
  await row.click();
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: /Delete 1 note/ }).click();
  await expect(page.getByTestId("browse-delete-dialog")).toBeVisible();
  await page.waitForTimeout(300);
  expect(await activeId(page)).toBe("browse-delete-cancel");
  await page.keyboard.press("ArrowRight");
  expect(await activeId(page)).toBe("browse-delete-confirm");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("browse-delete-dialog")).toHaveCount(0);
  await expect(browse.locator("tbody tr")).toHaveCount(0);
});
