import { expect, test, type Locator } from "./fixtures/test";

import {
  openActivityPanel,
  openPanelFromSidebar,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";


// The suite shares one library; earlier files leave more cards than the
// default 100-row page. A wider page keeps rows created by a test on page one
// when the test asserts them without first searching.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 200 }),
    );
  });
});

/** The editor setting follows the account, so tests must not inherit a pane. */
async function resetBrowserEditorSetting(
  request: import("@playwright/test").APIRequestContext,
) {
  const settings = (await (await request.get(`/v1/settings`)).json()) as {
    version: number;
  };
  const response = await request.patch(`/v1/settings`, {
    data: {
      version: settings.version,
      browser: { editor_open: false },
    },
  });
  expect(response.ok()).toBeTruthy();
}

/** No-op drops keep the selection, so the button may read Select none. */
async function ensureAllSelected(browse: Locator) {
  const button = browse.getByRole("button", {
    name: /^Select (all|none)$/,
  });
  if ((await button.innerText()).trim() === "Select all") {
    await button.click();
  }
}

test("selected cards drag onto flags, decks, and tags", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  const targetName = `Drag target ${stamp}`;
  const targetDeck = await request.post(`/v1/decks`, {
    data: { name: targetName, preset_id: defaultDeck.preset_id },
  });
  expect(targetDeck.ok()).toBeTruthy();
  const targetDeckId = ((await targetDeck.json()) as { deck_id: string })
    .deck_id;
  const tag = `dragtag${stamp}`;

  const seeded: Array<{
    note_id: string;
    cards: Array<{ card_id: string }>;
  }> = [];
  for (const [index, letter] of ["A", "B", "C"].entries()) {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: defaultDeck.deck_id,
        fields: { front: `${letter} ${stamp}`, back: "Drag answer" },
        tags: index === 0 ? [tag] : [],
      },
    });
    expect(created.ok()).toBeTruthy();
    seeded.push(await created.json());
  }
  const cardIds = seeded.map((note) => note.cards[0]!.card_id);
  const noteIds = seeded.map((note) => note.note_id);

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const search = browse.getByLabel("Search cards");
  await search.fill(String(stamp));
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(3);

  const row = (letter: string) =>
    browse.locator("tbody tr", { hasText: `${letter} ${stamp}` });
  const dragTo = async (source: Locator, target: Locator) => {
    await source.evaluate((node) => {
      const transfer = new DataTransfer();
      (window as unknown as { __testDrag?: DataTransfer }).__testDrag =
        transfer;
      node.dispatchEvent(
        new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
      );
    });
    await page.waitForTimeout(50);
    await target.evaluate((node) => {
      const transfer = (window as unknown as { __testDrag?: DataTransfer })
        .__testDrag;
      node.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    });
    await page.waitForTimeout(50);
    await target.evaluate((node) => {
      const transfer = (window as unknown as { __testDrag?: DataTransfer })
        .__testDrag;
      node.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    });
    await source.evaluate((node) => {
      node.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
    });
  };

  // An unselected row drags only itself, even when another row is selected.
  await row("B").click();
  await dragTo(row("A"), browse.locator('[data-flag="4"]'));
  await expect(browse.getByText("Flag set on 1 card.")).toBeVisible();
  await expect
    .poll(async () => {
      const response = await request.get(`/v1/cards/${cardIds[0]}/flag`);
      return ((await response.json()) as { flag: number }).flag;
    })
    .toBe(4);
  const untouched = await request.get(`/v1/cards/${cardIds[1]}/flag`);
  expect(((await untouched.json()) as { flag: number }).flag).toBe(0);

  // A full selection moves every card's flag in one drop; the card already
  // set above is skipped, so the message reports the cards that changed.
  await ensureAllSelected(browse);
  await dragTo(row("A"), browse.locator('[data-flag="4"]'));
  await expect(browse.getByText("Flag set on 2 cards.")).toBeVisible();

  // Deck drops move the affected notes.
  await ensureAllSelected(browse);
  await dragTo(row("A"), browse.locator(`[data-deck-path="${targetName}"]`));
  await expect(
    browse.getByText(`Moved 3 notes to ${targetName}.`),
  ).toBeVisible();
  for (const noteId of noteIds) {
    const note = await request.get(`/v1/notes/${noteId}`);
    expect(((await note.json()) as { deck_id: string }).deck_id).toBe(
      targetDeckId,
    );
  }

  // Tag drops add the tag; the note that already had it is unchanged.
  await browse
    .getByLabel("Browse filters")
    .getByRole("button", { name: /Tags section$/ })
    .click();
  await ensureAllSelected(browse);
  await dragTo(row("A"), browse.locator(`[data-tag-path="${tag}"]`));
  await expect(browse.getByText(`Added “${tag}” to 2 notes.`)).toBeVisible();

  // Dropping the same tag again changes nothing.
  await ensureAllSelected(browse);
  await dragTo(row("A"), browse.locator(`[data-tag-path="${tag}"]`));
  await expect(
    browse.getByText(`Every selected note already has “${tag}”.`),
  ).toBeVisible();

  // Card State is not a drop target; the previous message and flags survive.
  await ensureAllSelected(browse);
  await dragTo(
    row("A"),
    browse
      .getByLabel("Browse filters")
      .locator("section")
      .filter({ hasText: "Card State" })
      .locator("[data-browse-section-body]"),
  );
  await expect(
    browse.getByText(`Every selected note already has “${tag}”.`),
  ).toBeVisible();
  const stillBlue = await request.get(`/v1/cards/${cardIds[0]}/flag`);
  expect(((await stillBlue.json()) as { flag: number }).flag).toBe(4);
});

test("drag confirmation, undo, redo, and keyboard history", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  const targetName = `Confirm target ${stamp}`;
  const targetDeck = await request.post(`/v1/decks`, {
    data: { name: targetName, preset_id: defaultDeck.preset_id },
  });
  expect(targetDeck.ok()).toBeTruthy();
  const tag = `confirmtag${stamp}`;

  const seeded: Array<{
    note_id: string;
    cards: Array<{ card_id: string }>;
  }> = [];
  for (const [index, letter] of ["A", "B", "C"].entries()) {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: defaultDeck.deck_id,
        fields: { front: `${letter} ${stamp}`, back: "Drag answer" },
        tags: index === 0 ? [tag] : [],
      },
    });
    expect(created.ok()).toBeTruthy();
    seeded.push(await created.json());
  }
  const cardIds = seeded.map((note) => note.cards[0]!.card_id);
  const noteIds = seeded.map((note) => note.note_id);
  await request.put(`/v1/cards/${cardIds[0]}/flag`, {
    data: { flag: 1 },
  });
  await request.put(`/v1/cards/${cardIds[1]}/flag`, {
    data: { flag: 3 },
  });

  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem(
      "fsrs-cards.drag-confirm.v1",
      JSON.stringify({ deck: true, tags: false, flags: false, minCards: 1 }),
    );
  });
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(String(stamp));
  await search.press("Enter");
  await expect(browse.locator("tbody tr")).toHaveCount(3);

  const row = (letter: string) =>
    browse.locator("tbody tr", { hasText: `${letter} ${stamp}` });
  const dragTo = async (source: Locator, target: Locator) => {
    await source.evaluate((node) => {
      const transfer = new DataTransfer();
      (window as unknown as { __testDrag?: DataTransfer }).__testDrag =
        transfer;
      node.dispatchEvent(
        new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
      );
    });
    await page.waitForTimeout(50);
    await target.evaluate((node) => {
      const transfer = (window as unknown as { __testDrag?: DataTransfer })
        .__testDrag;
      node.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    });
    await page.waitForTimeout(50);
    await target.evaluate((node) => {
      const transfer = (window as unknown as { __testDrag?: DataTransfer })
        .__testDrag;
      node.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    });
    await source.evaluate((node) => {
      node.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
    });
  };
  const deckOf = async (noteId: string) =>
    (
      (await (await request.get(`/v1/notes/${noteId}`)).json()) as {
        deck_id: string;
      }
    ).deck_id;
  const flags = async () =>
    Promise.all(
      cardIds.map(async (cardId) =>
        (
          (await (
            await request.get(`/v1/cards/${cardId}/flag`)
          ).json()) as { flag: number }
        ).flag,
      ),
    );
  const tagsOf = async (noteId: string) =>
    (
      (await (await request.get(`/v1/notes/${noteId}`)).json()) as {
        tags: string[];
      }
    ).tags;

  await ensureAllSelected(browse);
  await dragTo(row("A"), browse.locator(`[data-deck-path="${targetName}"]`));
  const dialog = browse.getByTestId("browse-drag-confirm");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    `Move 3 cards (3 notes) to “${targetName}”?`,
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  for (const noteId of noteIds) {
    expect(await deckOf(noteId)).toBe(defaultDeck.deck_id);
  }

  await dragTo(row("A"), browse.locator(`[data-deck-path="${targetName}"]`));
  await dialog.getByRole("button", { name: "Move cards" }).click();
  await expect(browse.getByText(`Moved 3 notes to ${targetName}.`)).toBeVisible();
  await expect(browse.getByTestId("browse-undo")).toBeEnabled();
  await expect(browse.getByTestId("browse-undo-wrap")).toHaveAttribute(
    "title",
    `Undo: Move 3 notes to ${targetName} (Ctrl+Z). Undoes drag changes to flags, decks, and tags.`,
  );
  await expect(browse.getByTestId("browse-redo-wrap")).toHaveAttribute(
    "title",
    "Nothing to redo. Drag changes to flags, decks, and tags can be redone.",
  );
  await browse.getByTestId("browse-undo").click();
  await expect(
    browse.getByText(`Undid: Move 3 notes to ${targetName}.`),
  ).toBeVisible();
  for (const noteId of noteIds) {
    expect(await deckOf(noteId)).toBe(defaultDeck.deck_id);
  }
  await browse.getByTestId("browse-redo").click();
  await expect(
    browse.getByText(`Redid: Move 3 notes to ${targetName}.`),
  ).toBeVisible();
  for (const noteId of noteIds) {
    expect(await deckOf(noteId)).not.toBe(defaultDeck.deck_id);
  }

  await ensureAllSelected(browse);
  await dragTo(row("A"), browse.locator('[data-flag="4"]'));
  await expect(browse.getByText("Flag set on 3 cards.")).toBeVisible();
  await browse.getByTestId("browse-undo").click();
  await expect.poll(flags).toEqual([1, 3, 0]);
  await browse.getByTestId("browse-redo").click();
  await expect.poll(flags).toEqual([4, 4, 4]);

  await browse
    .getByLabel("Browse filters")
    .getByRole("button", { name: /Tags section$/ })
    .click();
  await ensureAllSelected(browse);
  await dragTo(row("A"), browse.locator(`[data-tag-path="${tag}"]`));
  await expect(browse.getByText(`Added “${tag}” to 2 notes.`)).toBeVisible();
  await browse.getByTestId("browse-undo").click();
  expect(await tagsOf(noteIds[0]!)).toContain(tag);
  expect(await tagsOf(noteIds[1]!)).not.toContain(tag);
  expect(await tagsOf(noteIds[2]!)).not.toContain(tag);
  await browse.getByTestId("browse-redo").click();
  for (const noteId of noteIds) {
    expect(await tagsOf(noteId)).toContain(tag);
  }

  // Keyboard undo/redo works while the table has focus.
  await row("A").focus();
  await page.keyboard.press("Control+z");
  await expect(
    browse.getByText(`Undid: Add “${tag}” to 2 notes.`),
  ).toBeVisible();
  await page.keyboard.press("Control+Shift+z");
  await expect(
    browse.getByText(`Redid: Add “${tag}” to 2 notes.`),
  ).toBeVisible();

  // The history lives in memory only.
  await page.reload();
  await openActivityPanel(page, "Browse", "Browse");
  await expect(page.getByTestId("browse-undo")).toBeDisabled();
  await expect(page.getByTestId("browse-redo")).toBeDisabled();
  await expect(page.getByTestId("browse-undo-wrap")).toHaveAttribute(
    "title",
    "Nothing to undo. Drag changes to flags, decks, and tags can be undone.",
  );
  await expect(page.getByTestId("browse-redo-wrap")).toHaveAttribute(
    "title",
    "Nothing to redo. Drag changes to flags, decks, and tags can be redone.",
  );
});

test("a whole-match selection drags every matching note to a deck", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  const targetName = `Match drag target ${stamp}`;
  const targetDeck = await request.post(`/v1/decks`, {
    data: { name: targetName, preset_id: defaultDeck.preset_id },
  });
  expect(targetDeck.ok()).toBeTruthy();
  const targetDeckId = ((await targetDeck.json()) as { deck_id: string })
    .deck_id;
  const tag = `matchdrag${stamp}`;

  const noteIds: string[] = [];
  for (let index = 0; index < 51; index += 1) {
    const created = await request.post(`/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: defaultDeck.deck_id,
        fields: { front: `MD ${stamp} ${index}`, back: "Drag answer" },
        tags: [tag],
      },
    });
    expect(created.ok()).toBeTruthy();
    noteIds.push(((await created.json()) as { note_id: string }).note_id);
  }

  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 50 }),
    );
  });

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`tag:${tag}`);
  await search.press("Enter");
  await expect(browse).toContainText("1–50 of 51");
  await expect(browse.locator("table")).toHaveAttribute("aria-rowcount", "51");

  await browse.getByTestId("browse-select-matching").click();
  await expect(browse.getByTestId("browse-selection-count")).toHaveText(
    "All 51 matching cards selected",
  );

  const dragTo = async (source: Locator, target: Locator) => {
    await source.evaluate((node) => {
      const transfer = new DataTransfer();
      (window as unknown as { __testDrag?: DataTransfer }).__testDrag =
        transfer;
      node.dispatchEvent(
        new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
      );
    });
    await page.waitForTimeout(50);
    await target.evaluate((node) => {
      const transfer = (window as unknown as { __testDrag?: DataTransfer })
        .__testDrag;
      node.dispatchEvent(
        new DragEvent("dragover", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    });
    await page.waitForTimeout(50);
    await target.evaluate((node) => {
      const transfer = (window as unknown as { __testDrag?: DataTransfer })
        .__testDrag;
      node.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    });
    await source.evaluate((node) => {
      node.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
    });
  };

  await dragTo(
    browse.locator("tbody tr[data-card-id]").first(),
    browse.locator(`[data-deck-path="${targetName}"]`),
  );
  const dialog = browse.getByTestId("browse-drag-confirm");
  await expect(dialog).toContainText(
    `Move 51 cards (51 notes) to “${targetName}”?`,
  );
  await dialog.getByRole("button", { name: "Move cards" }).click();
  await expect(
    browse.getByText(`Moved 51 notes to ${targetName}.`),
  ).toBeVisible();
  await expect(browse.getByTestId("browse-selection-count")).toHaveText(
    "0 of 51 cards selected",
  );

  const moved: string[] = [];
  for (const noteId of noteIds) {
    const note = (await (await request.get(`/v1/notes/${noteId}`)).json()) as {
      deck_id: string;
    };
    if (note.deck_id === targetDeckId) {
      moved.push(noteId);
    }
  }
  expect(moved).toHaveLength(51);

  // Undo reverses every chunked request, not only the first 500 ids.
  await browse.getByTestId("browse-undo").click();
  await expect(
    browse.getByText(`Undid: Move 51 notes to ${targetName}.`),
  ).toBeVisible();
  for (const noteId of noteIds) {
    const note = (await (await request.get(`/v1/notes/${noteId}`)).json()) as {
      deck_id: string;
    };
    expect(note.deck_id).toBe(defaultDeck.deck_id);
  }
});

