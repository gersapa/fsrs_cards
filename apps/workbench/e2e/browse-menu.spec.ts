import { expect, test, type Locator, type Page } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import { runCommand } from "./support/commands";


interface SeededNote {
  noteId: string;
  cardId: string;
}

async function seed(
  request: import("@playwright/test").APIRequestContext,
): Promise<{ deckName: string; notes: SeededNote[] }> {
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const deckName = `Menu-${Date.now()}`;
  const deckResponse = await request.post(`/v1/decks`, {
    data: { name: deckName, preset_id: decks[0]?.preset_id },
  });
  expect(deckResponse.ok()).toBeTruthy();
  const deckId = ((await deckResponse.json()) as { deck_id: string }).deck_id;

  const notes: SeededNote[] = [];
  for (const letter of ["A", "B", "C", "D"]) {
    const response = await request.post(`/v1/notes`, {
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

async function openBrowse(page: Page, deckName: string): Promise<Locator> {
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

async function openMenu(browse: Locator, menu: string): Promise<void> {
  await browse.getByTestId("browse-menu").click();
  await browse.getByRole("menuitem", { name: menu, exact: true }).click();
}

const selectionText = (page: Page) =>
  page.getByTestId("browse-selection").locator("span").first();

test("the menu opens, switches categories, and closes from the keyboard", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const trigger = browse.getByTestId("browse-menu");

  await trigger.click();
  for (const label of ["Edit", "View", "Notes", "Cards", "Go", "Assistant", "Help"]) {
    await expect(
      browse.getByRole("menuitem", { name: label, exact: true }),
    ).toBeVisible();
  }
  await expect(
    browse.getByRole("menuitem", { name: "Select All (this page)" }),
  ).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(
    browse.getByRole("menuitem", { name: "Invert Selection" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(
    browse.getByRole("menuitem", { name: "Edit", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    browse.getByRole("menuitem", { name: "View", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(
    browse.getByRole("menuitemcheckbox", { name: "Toggle Sidebar" }),
  ).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(browse.getByRole("menu", { name: "Edit menu" })).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("Edit selects, inverts, and clears the page", async ({ page, request }) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);

  await openMenu(browse, "Edit");
  await browse.getByRole("menuitem", { name: "Select All (this page)" }).click();
  await expect(selectionText(page)).toContainText("4 of 4");

  await openMenu(browse, "Edit");
  await browse.getByRole("menuitem", { name: "Invert Selection" }).click();
  await expect(selectionText(page)).toContainText("0 of 4");

  await openMenu(browse, "Edit");
  await browse.getByRole("menuitem", { name: "Select All (this page)" }).click();
  await openMenu(browse, "Edit");
  await browse.getByRole("menuitem", { name: "Select None" }).click();
  await expect(selectionText(page)).toContainText("0 of 4");
});

test("View toggles the sidebar, columns, sort, and the editor layout", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const filters = browse.getByLabel("Browse filters");

  await expect(filters).toBeVisible();
  await openMenu(browse, "View");
  await browse.getByRole("menuitemcheckbox", { name: "Toggle Sidebar" }).click();
  await expect(filters).toHaveCount(0);
  await openMenu(browse, "View");
  await browse.getByRole("menuitemcheckbox", { name: "Toggle Sidebar" }).click();
  await expect(filters).toBeVisible();

  await openMenu(browse, "View");
  await browse.getByRole("menuitem", { name: "Columns", exact: false }).click();
  await browse.getByRole("menuitemcheckbox", { name: "State" }).click();
  await expect(browse.getByRole("columnheader", { name: /State/ })).toBeVisible();

  await openMenu(browse, "View");
  await browse.getByRole("menuitem", { name: "Sort By" }).click();
  await browse.getByRole("menuitemradio", { name: "Decks" }).click();
  await expect(browse.getByRole("columnheader", { name: /Deck/ })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );

  await openMenu(browse, "View");
  await browse.getByRole("menuitem", { name: "Editor Layout" }).click();
  await browse.getByRole("menuitemradio", { name: "Right" }).click();
  await expect(browse.getByRole("button", { name: "Dock bottom" })).toBeVisible();
});

test("Notes adds tags, marks, and shows planned actions as soon", async ({
  page,
  request,
}) => {
  const { deckName, notes } = await seed(request);
  const browse = await openBrowse(page, deckName);

  await browse.locator("tbody tr").first().click();
  await openMenu(browse, "Notes");
  await browse.getByRole("menuitem", { name: "Add Tags…" }).click();
  const tagsDialog = browse.getByRole("dialog", { name: "Add tags" });
  await tagsDialog.getByLabel("Tags", { exact: true }).fill("menu-check, exam::2026");
  await tagsDialog.getByRole("button", { name: "Add tags", exact: true }).click();
  await expect(page.getByText("Added 2 tags to 1 note.")).toBeVisible();
  const tagged = (await (
    await request.get(`/v1/notes/${notes[0]!.noteId}`)
  ).json()) as { tags: string[] };
  expect(tagged.tags).toContain("menu-check");
  expect(tagged.tags).toContain("exam::2026");

  await openMenu(browse, "Notes");
  await browse.getByRole("menuitem", { name: "Remove Tags…" }).click();
  const removeDialog = browse.getByRole("dialog", { name: "Remove tags" });
  await removeDialog.getByLabel("Tags", { exact: true }).fill("menu-check");
  await removeDialog.getByRole("button", { name: "Remove tags", exact: true }).click();
  await expect(page.getByText("Removed 1 tag from 1 note.")).toBeVisible();
  const untagged = (await (
    await request.get(`/v1/notes/${notes[0]!.noteId}`)
  ).json()) as { tags: string[] };
  expect(untagged.tags).not.toContain("menu-check");

  await openMenu(browse, "Notes");
  await browse.getByRole("menuitemcheckbox", { name: "Mark Notes" }).click();
  await expect(page.getByText("Marked 1 note.")).toBeVisible();

  await openMenu(browse, "Notes");
  for (const name of ["Find & Replace…", "Clear Unused Tags"]) {
    await expect(browse.getByRole("menuitem", { name })).toBeDisabled();
  }
  // Find Duplicates is implemented; only the two planned actions stay disabled.
  await expect(
    browse.getByRole("menuitem", { name: "Find Duplicates" }),
  ).toBeEnabled();
  await expect(browse.getByText("soon").first()).toBeVisible();
});

test("Cards changes deck, sets a flag, and shows card info", async ({
  page,
  request,
}) => {
  const { deckName, notes } = await seed(request);
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  // Move into a throwaway deck so the shared Default deck keeps its contents.
  // Create it before the panel mounts so its deck list already includes it.
  const targetName = `MenuTarget-${Date.now()}`;
  const targetResponse = await request.post(`/v1/decks`, {
    data: { name: targetName, preset_id: decks[0]?.preset_id },
  });
  expect(targetResponse.ok()).toBeTruthy();
  const target = (await targetResponse.json()) as { deck_id: string };
  const browse = await openBrowse(page, deckName);

  await browse.locator("tbody tr").first().click();
  await openMenu(browse, "Cards");
  await browse.getByRole("menuitem", { name: "Change Deck…" }).click();
  const deckDialog = browse.getByRole("dialog", { name: "Change deck" });
  await expect(
    deckDialog.getByRole("option", { name: `${deckName} (current deck)` }),
  ).toBeVisible();
  await deckDialog.getByLabel("Filter decks").fill(targetName);
  await deckDialog.getByRole("option", { name: new RegExp(targetName) }).click();
  await deckDialog.getByRole("button", { name: "Move" }).click();
  await expect(page.getByText("Moved 1 note.")).toBeVisible();
  const moved = (await (
    await request.get(`/v1/notes/${notes[0]!.noteId}`)
  ).json()) as { deck_id: string };
  expect(moved.deck_id).toBe(target.deck_id);

  await browse.getByLabel("Search cards").fill(`deck:${deckName}`);
  await browse.getByLabel("Search cards").press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(3);
  await browse.locator("tbody tr").first().click();
  await openMenu(browse, "Cards");
  await browse.getByRole("menuitem", { name: "Flag", exact: false }).click();
  await browse.getByRole("menuitemradio", { name: "Blue" }).click();
  await expect(page.getByText("Flag set on 1 card.")).toBeVisible();
  const remaining = (await (
    await request.get(`/v1/browser/cards?query=${encodeURIComponent(
      `deck:${deckName}`,
    )}`)
  ).json()) as { items: Array<{ card_id: string; flag: number }> };
  expect(remaining.items.some((row) => row.flag === 4)).toBe(true);

  await openMenu(browse, "Cards");
  await browse.getByRole("menuitem", { name: "Card Info" }).click();
  const info = browse.getByRole("dialog", { name: "Card info" });
  await expect(info).toBeVisible();
  await info.getByRole("button", { name: "Close", exact: true }).click();

  await openMenu(browse, "Cards");
  await expect(browse.getByRole("menuitem", { name: "Grade Now" })).toBeDisabled();
  await expect(browse.getByRole("menuitem", { name: "Reposition" })).toBeDisabled();
});

test("Go focuses the search box and moves through the list", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);
  const rows = browse.locator("tbody tr");

  await openMenu(browse, "Go");
  await browse.getByRole("menuitem", { name: "Find", exact: true }).click();
  await expect(browse.getByLabel("Search cards")).toBeFocused();

  await rows.nth(0).click();
  await openMenu(browse, "Go");
  await browse.getByRole("menuitem", { name: "Last Card" }).click();
  await expect(rows.nth(3)).toBeFocused();
  await openMenu(browse, "Go");
  await browse.getByRole("menuitem", { name: "Previous Card" }).click();
  await expect(rows.nth(2)).toBeFocused();
});

test("Alt-safe shortcuts act on the selection", async ({ page, request }) => {
  const { deckName } = await seed(request);
  const browse = await openBrowse(page, deckName);

  await browse.locator("tbody tr").first().click();
  await page.keyboard.press("Control+Alt+Digit1");
  await expect(page.getByText("Flag set on 1 card.")).toBeVisible();

  await page.keyboard.press("Control+Alt+KeyS");
  await expect(selectionText(page)).toContainText("3 of 4");

  await page.keyboard.press("Control+KeyF");
  await expect(browse.getByLabel("Search cards")).toBeFocused();
});

test("a detached Browse window keeps its own menu and row menu", async ({
  page,
  request,
}) => {
  const { deckName } = await seed(request);
  await openBrowse(page, deckName);

  const popupPromise = page.waitForEvent("popup");
  await runCommand(page, "Detach pane to a window");
  const popup = await popupPromise;
  await expect(popup).toHaveURL(/popout\.html/);

  const detached = popup.getByTestId("browse-panel");
  await expect(detached).toBeVisible();
  await expect(detached.getByTestId("browse-menu-bar")).toBeVisible();

  await openMenu(detached, "View");
  await detached
    .getByRole("menuitemcheckbox", { name: "Toggle Sidebar" })
    .click();
  await expect(detached.getByLabel("Browse filters")).toHaveCount(0);

  await detached.locator("tbody tr").first().click({ button: "right" });
  await expect(
    popup.getByRole("menu", { name: "Card actions" }),
  ).toBeVisible();
  await expect(page.getByRole("menu", { name: "Card actions" })).toHaveCount(0);
});
