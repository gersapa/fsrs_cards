import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "./fixtures/test";

import { openActivityPanel } from "./support/activity";

async function createDeck(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    preset_id: string;
  }>;
  const response = await request.post("/v1/decks", {
    data: { name, preset_id: decks[0]?.preset_id },
  });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { deck_id: string }).deck_id;
}

async function createNote(
  request: APIRequestContext,
  deckId: string,
  tag: string,
  label: string,
): Promise<{ noteId: string }> {
  const response = await request.post("/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front: label, back: `Answer ${label}` },
      tags: [tag],
    },
  });
  expect(response.ok()).toBeTruthy();
  return { noteId: ((await response.json()) as { note_id: string }).note_id };
}

async function openBrowse(page: Page): Promise<Locator> {
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  return browse;
}

test("the editor's deck picker creates a deck and reopens with it selected", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });

  const name = `EditorPicker-${Date.now()}`;
  await notes.getByRole("button", { name: "Card properties" }).click();
  await notes.getByRole("menuitem", { name: /^Deck/ }).click();
  const picker = notes.getByRole("dialog", { name: "Choose deck" });
  await expect(picker).toBeVisible();

  await picker.getByRole("button", { name: "New deck…" }).click();
  const newDeck = notes.getByRole("dialog", { name: "New deck" });
  await expect(newDeck).toBeVisible();
  await newDeck.getByLabel("New deck name").fill(name);
  await newDeck.getByRole("button", { name: "Add deck" }).click();
  await expect(newDeck).toHaveCount(0);

  await expect(picker).toBeVisible();
  const created = picker.getByRole("option", { name });
  await expect(created).toBeVisible();
  await expect(created).toHaveAttribute("aria-selected", "true");

  await picker.getByRole("button", { name: "Choose" }).click();
  await expect(picker).toHaveCount(0);
  // Choosing a deck returns to Card properties on the Deck row.
  await expect(notes.getByRole("menu", { name: "Card properties" })).toBeVisible();
  await expect(
    notes.getByRole("menuitem", { name: /^Deck/ }),
  ).toBeFocused();
  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
    name: string;
  }>;
  const deck = decks.find((entry) => entry.name === name);
  expect(deck).toBeTruthy();
  await expect(notes.getByLabel("Note deck")).toHaveValue(deck!.deck_id);
});

test("the Browser's deck picker creates a deck and moves into it", async ({
  page,
  request,
}) => {
  const sourceName = `BrowsePicker-${Date.now()}`;
  const sourceDeckId = await createDeck(request, sourceName);
  const note = await createNote(request, sourceDeckId, `picker-${Date.now()}`, "Picker note");
  const browse = await openBrowse(page);

  await browse.getByLabel("Search cards").fill(`deck:${sourceName}`);
  await browse.getByLabel("Search cards").press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(1);
  await browse.locator("tbody tr").first().click();
  await browse.getByTestId("browse-menu").click();
  await browse.getByRole("menuitem", { name: "Cards", exact: true }).click();
  await browse.getByRole("menuitem", { name: "Change Deck…" }).click();

  const picker = browse.getByRole("dialog", { name: "Change deck" });
  await expect(
    picker.getByRole("option", { name: `${sourceName} (current deck)` }),
  ).toBeVisible();

  const targetName = `BrowsePickerTarget-${Date.now()}`;
  await picker.getByRole("button", { name: "New deck…" }).click();
  const newDeck = browse.getByRole("dialog", { name: "New deck" });
  await expect(newDeck).toBeVisible();
  await newDeck.getByLabel("New deck name").fill(targetName);
  await newDeck.getByRole("button", { name: "Add deck" }).click();
  await expect(newDeck).toHaveCount(0);

  await expect(picker).toBeVisible();
  await expect(
    picker.getByRole("option", { name: targetName }),
  ).toHaveAttribute("aria-selected", "true");
  await picker.getByRole("button", { name: "Move" }).click();
  await expect(page.getByText("Moved 1 note.")).toBeVisible();

  const decks = (await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
    name: string;
  }>;
  const target = decks.find((entry) => entry.name === targetName);
  expect(target).toBeTruthy();
  const moved = (await (
    await request.get(`/v1/notes/${note.noteId}`)
  ).json()) as { deck_id: string };
  expect(moved.deck_id).toBe(target!.deck_id);
});

test("a mixed Browser selection shows Mixed decks and marks none", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const deckA = await createDeck(request, `MixedA-${stamp}`);
  const deckB = await createDeck(request, `MixedB-${stamp}`);
  const tag = `mixed-${stamp}`;
  await createNote(request, deckA, tag, "Mixed A");
  await createNote(request, deckB, tag, "Mixed B");
  const browse = await openBrowse(page);

  await browse.getByLabel("Search cards").fill(`tag:${tag}`);
  await browse.getByLabel("Search cards").press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(2);
  await browse.locator("tbody tr").first().click();
  await browse.locator("tbody tr").nth(1).click({ modifiers: ["Control"] });
  await browse.getByTestId("browse-menu").click();
  await browse.getByRole("menuitem", { name: "Cards", exact: true }).click();
  await browse.getByRole("menuitem", { name: "Change Deck…" }).click();

  const picker = browse.getByRole("dialog", { name: "Change deck" });
  await expect(picker.getByTestId("deck-picker-mixed")).toBeVisible();
  await expect(picker.getByTestId("deck-picker-current")).toHaveCount(0);
});
