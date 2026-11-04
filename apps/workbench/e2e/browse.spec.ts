import { expect, test } from "@playwright/test";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

test("the browse panel lists, searches, and filters cards", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const front = `Browse card ${stamp}`;
  const tag = `browse-${stamp}`;
  const parentDeckName = `Tree-${stamp}`;

  // A parent deck and its child give the sidebar a two-level tree.
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const parentDeck = await request.post(`${API}/v1/decks`, {
    data: { name: parentDeckName, preset_id: decks[0]!.preset_id },
  });
  expect(parentDeck.ok()).toBeTruthy();
  const parentDeckId = ((await parentDeck.json()) as { deck_id: string })
    .deck_id;
  const childDeckName = `child-${stamp}`;
  const childDeck = await request.post(`${API}/v1/decks`, {
    data: {
      name: childDeckName,
      preset_id: decks[0]!.preset_id,
      parent_id: parentDeckId,
    },
  });
  expect(childDeck.ok()).toBeTruthy();
  const childDeckId = ((await childDeck.json()) as { deck_id: string })
    .deck_id;

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Browse answer");
  await notes
    .getByRole("textbox", { name: "Tags" })
    .fill(`${tag}, nest-${stamp}::leaf`);
  await notes.getByRole("button", { name: "Save" }).click();

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const row = browse.locator("tbody tr", { hasText: front });
  await expect(row).toBeVisible();

  // Search by tag, then by field text, and show the empty state.
  const search = browse.getByLabel("Search cards");
  await search.fill(`tag:${tag}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr", { hasText: front })).toHaveCount(1);

  await search.fill(`front:${stamp}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr", { hasText: front })).toHaveCount(1);

  await search.fill("no-such-card-anywhere");
  await search.press("Enter");
  await expect(browse.getByText("No cards match this search.")).toBeVisible();
  await browse.getByRole("button", { name: "Clear search" }).click();
  await expect(browse.locator("tbody tr", { hasText: front })).toBeVisible();

  // The sidebar deck filter writes the same query language.
  await browse
    .getByRole("button", { name: /^Default \(/ })
    .first()
    .click();
  await expect(browse.getByLabel("Search cards")).toHaveValue("deck:Default");
  await expect(browse.locator("tbody tr", { hasText: front })).toBeVisible();

  // Selecting a row loads the note into the embedded card editor.
  await browse.locator("tbody tr", { hasText: front }).click();
  const editor = browse.getByTestId("browser-edit-card");
  await expect(editor).toBeVisible();
  await expect(editor.getByRole("textbox", { name: /back/i })).toHaveValue(
    "Browse answer",
  );
  // The embedded editor's own dialogs open over the browser, not as a blank scrim.
  await editor.getByRole("button", { name: "Open…", exact: true }).click();
  const openNote = browse.getByRole("dialog", { name: "Open note" });
  await expect(openNote).toBeVisible();
  await openNote.getByRole("button", { name: "Close open note" }).click();
  await editor.getByRole("button", { name: "Preview", exact: true }).click();
  const previewDialog = browse.getByRole("dialog", { name: "Preview" });
  await expect(previewDialog).toBeVisible();
  await previewDialog.getByRole("button", { name: "Close preview" }).click();
  // Docked at the bottom, the editor spans the full table width.
  const tableBox = await browse.locator("table").boundingBox();
  const editorBox = await editor.boundingBox();
  expect(editorBox!.width).toBeGreaterThan(tableBox!.width - 20);
  await expect(browse.getByTestId("browse-selection")).toContainText(
    "1 of 1 card selected",
  );

  // The editor pane floats at the bottom, resizes, and collapses.
  await expect(browse.getByTestId("browse-editor-resizer")).toBeVisible();
  await browse.getByRole("button", { name: "Hide card editor", exact: true }).click();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  // The browser's top bar always carries a restore control.
  await browse.getByRole("button", { name: "Show card editor pane" }).click();
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();
  await browse.getByRole("button", { name: "Hide card editor", exact: true }).click();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  // Edit in the selection bar is a second way back; its controls sit on its top bar.
  await browse.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();
  await browse.getByRole("button", { name: "Dock right" }).click();
  await expect(browse.getByRole("button", { name: "Dock bottom" })).toBeVisible();
  // Docked right, the fields stack above the preview; its divider is horizontal.
  await expect(
    browse
      .getByTestId("browser-edit-card")
      .getByRole("separator", { name: "Resize preview" }),
  ).toHaveAttribute("aria-orientation", "horizontal");
  await browse.getByRole("button", { name: "Dock bottom" }).click();
  await expect(
    browse
      .getByTestId("browser-edit-card")
      .getByRole("separator", { name: "Resize preview" }),
  ).toHaveAttribute("aria-orientation", "vertical");

  // The editor's Window button opens a floating, movable, resizable editor.
  await editor.getByRole("button", { name: "Open editor in a window" }).click();
  const floating = page.getByRole("dialog", { name: "Card editor window" });
  await expect(floating).toBeVisible();
  // The embedded pane steps aside while the floating editor is open.
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  await expect(floating.getByRole("textbox", { name: /front/i })).toHaveValue(
    front,
  );
  const beforeMove = (await floating.boundingBox())!;
  const titleBar = (await floating
    .getByText("Card editor", { exact: true })
    .boundingBox())!;
  await page.mouse.move(titleBar.x + 20, titleBar.y + 6);
  await page.mouse.down();
  await page.mouse.move(titleBar.x + 90, titleBar.y + 46, { steps: 8 });
  await page.mouse.up();
  const afterMove = (await floating.boundingBox())!;
  expect(Math.abs(afterMove.x - beforeMove.x)).toBeGreaterThan(20);

  const resizeHandle = floating.getByRole("separator", {
    name: "Resize card editor window",
  });
  const handleBox = (await resizeHandle.boundingBox())!;
  await page.mouse.move(handleBox.x + 6, handleBox.y + 6);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + 90, handleBox.y + 70, { steps: 8 });
  await page.mouse.up();
  const afterResize = (await floating.boundingBox())!;
  expect(afterResize.width).toBeGreaterThan(afterMove.width + 30);

  await floating
    .getByRole("button", { name: "Close card editor window" })
    .click();
  await expect(floating).toHaveCount(0);
  await expect(browse).toBeVisible();
  // Closing the floating editor restores the embedded pane that it collapsed.
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();

  // The blue toolbar button opens the same window with the current note.
  await browse.getByTestId("browse-editor-window").click();
  await expect(page.getByRole("dialog", { name: "Card editor window" })).toBeVisible();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  await page
    .getByRole("dialog", { name: "Card editor window" })
    .getByRole("button", { name: "Close card editor window" })
    .click();
  await expect(page.getByRole("dialog", { name: "Card editor window" })).toHaveCount(0);
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();

  // Column chooser adds the State column.
  await browse.getByRole("button", { name: "Columns ▾" }).click();
  await browse
    .getByRole("menu")
    .getByRole("checkbox", { name: "State" })
    .click();
  await expect(browse.getByRole("columnheader", { name: /State/ })).toBeVisible();
  await browse.getByRole("button", { name: "Columns ▾" }).click();

  // A saved search persists in this browser profile.
  const savedName = `Hard cards ${stamp}`;
  await search.fill("prop:lapses>=2");
  await search.press("Enter");
  // The Saved Searches section carries its own save action.
  await browse.getByRole("button", { name: /Save current search/ }).click();
  const dialog = browse.getByRole("dialog", { name: "Save Search" });
  await dialog.getByLabel("Name").fill(savedName);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    browse.getByRole("button", { name: savedName, exact: true }),
  ).toBeVisible();

  // Ctrl appends AND, Shift appends OR, and Alt negates, as in Anki.
  await browse.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(search).toHaveValue("");
  const filters = browse.getByLabel("Browse filters");
  // A child deck indents one level under its parent.
  const parentDeckRow = filters.getByRole("button", {
    name: parentDeckName,
    exact: true,
  });
  const childDeckRow = filters.getByRole("button", {
    name: childDeckName,
    exact: true,
  });
  await expect(parentDeckRow).toBeVisible();
  await expect(childDeckRow).toBeVisible();
  const parentDeckX = (await parentDeckRow.boundingBox())!.x;
  const childDeckX = (await childDeckRow.boundingBox())!.x;
  expect(childDeckX).toBeGreaterThan(parentDeckX + 6);
  // Each filter row carries its card total, like the tag tree.
  await expect(filters.getByRole("button", { name: /^New \(\d+\)$/ })).toBeVisible();
  await expect(
    filters.getByRole("button", { name: /^Default \(\d+\)$/ }),
  ).toBeVisible();
  await filters
    .getByRole("button", { name: /^New \(/ })
    .click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("is:new");
  await filters
    .getByRole("button", { name: /^Review \(/ })
    .click({ modifiers: ["Shift"] });
  await expect(search).toHaveValue("(is:new or is:review)");
  await filters
    .getByRole("button", { name: /^Learning \(/ })
    .click({ modifiers: ["Alt"] });
  await expect(search).toHaveValue("(is:new or is:review) -is:learn");

  // The sidebar has its own filter box.
  const sidebarFilter = browse.getByLabel("Filter sidebar");
  await sidebarFilter.fill("Default");
  await expect(
    browse.getByRole("button", { name: /^Cloze \(/ }),
  ).toHaveCount(0);

  // Enter expands matching sections and nested parents down to the match.
  const tagsHeader = filters.locator("section > button", { hasText: "Tags" });
  await expect(tagsHeader).toHaveAttribute("aria-expanded", "false");
  await sidebarFilter.fill(`nest-${stamp}::leaf`);
  await expect(tagsHeader).toHaveAttribute("aria-expanded", "false");
  await sidebarFilter.press("Enter");
  await expect(tagsHeader).toHaveAttribute("aria-expanded", "true");
  await expect(
    filters.getByRole("button", { name: "leaf (1)", exact: true }),
  ).toBeVisible();
  // The matching row carries only the deck-selection background; its text keeps
  // the normal filter-row styling.
  await expect(
    filters.getByRole("button", { name: "leaf (1)", exact: true }),
  ).toHaveCSS("background-color", "rgb(60, 60, 60)");
  await expect(
    filters.getByRole("button", { name: "leaf (1)", exact: true }),
  ).toHaveCSS("color", "rgb(169, 169, 169)");
  // The parent is revealed too, so the nested path is readable, and the child
  // is indented one level under it.
  await expect(
    filters.getByRole("button", { name: `nest-${stamp} (1)`, exact: true }),
  ).toBeVisible();
  const parentBox = await filters
    .getByRole("button", { name: `nest-${stamp} (1)`, exact: true })
    .boundingBox();
  const leafBox = await filters
    .getByRole("button", { name: "leaf (1)", exact: true })
    .boundingBox();
  expect(leafBox!.x).toBeGreaterThan(parentBox!.x + 6);

  // Leave the sidebar as it was for the section-order test.
  await request.delete(`${API}/v1/decks/${childDeckId}`);
  await request.delete(`${API}/v1/decks/${parentDeckId}`);
});

test("live search is an opt-in type-ahead mode", async ({ page }) => {
  const stamp = Date.now();
  const front = `Live search card ${stamp}`;

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Live answer");
  await notes.getByRole("button", { name: "Save" }).click();

  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  const live = browse.getByRole("button", { name: "Live search" });
  const row = browse.locator("tbody tr", { hasText: front });

  // Live is off by default: typing alone changes nothing until Enter.
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await expect(row).toBeVisible();
  await search.fill("no-such-card-anywhere");
  await page.waitForTimeout(500);
  await expect(row).toBeVisible();
  await search.press("Enter");
  await expect(browse.getByText("No cards match this search.")).toBeVisible();

  // Enabled: the table follows typing with no Enter.
  await browse.getByRole("button", { name: "Clear search" }).click();
  await live.click();
  await expect(live).toHaveAttribute("aria-pressed", "true");
  await search.fill("no-such-card-anywhere");
  await expect(browse.getByText("No cards match this search.")).toBeVisible();

  // Turning it off returns to Enter-only behavior.
  await live.click();
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await browse.getByRole("button", { name: "Clear search" }).click();
  await expect(row).toBeVisible();
  await search.fill("no-such-card-anywhere");
  await page.waitForTimeout(500);
  await expect(row).toBeVisible();
  await search.press("Enter");
  await expect(browse.getByText("No cards match this search.")).toBeVisible();
});

test("the browse activity opens and focuses one panel", async ({ page }) => {
  await page.goto("/");
  const browseButton = page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true });
  await browseButton.click();
  await expect(page.getByTestId("browse-panel")).toHaveCount(1);
  await browseButton.click();
  await expect(page.getByTestId("browse-panel")).toHaveCount(1);
});

test("sidebar filter sections drag into a new order and remember it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1024 });
  const openBrowse = async () => {
    await page.goto("/");
    await page
      .getByTestId("activity-bar")
      .getByRole("button", { name: "Browse", exact: true })
      .click();
    await expect(page.getByTestId("browse-panel")).toBeVisible();
    // Decks, note types, and counts load asynchronously and insert rows, so
    // wait for them before measuring drag coordinates.
    await expect(
      page.getByLabel("Browse filters").getByRole("button", {
        name: /^Default/,
      }),
    ).toBeVisible();
  };
  await openBrowse();
  const filters = page.getByLabel("Browse filters");
  const headers = filters.locator(
    "section > button[title^='Drag to reorder']",
  );
  await expect(headers).toHaveCount(5);
  const order = async () =>
    (await headers.allInnerTexts()).map((text) =>
      text.replace(/[▾▸⠿]/g, "").trim(),
    );
  expect(await order()).toEqual([
    "FLAGS",
    "CARD STATE",
    "DECKS",
    "NOTE TYPES",
    "TAGS",
  ]);

  // Saved Searches and Today stay pinned; only the five content sections move.
  // Dropping on the lower half of a title bar places the section after it.
  // Dispatch the HTML5 drag events directly: the sidebar can be taller than the
  // viewport once the library has many decks, so coordinate-based drags are
  // fragile under a shared E2E library.
  const dragSection = async (from: string, to: string) => {
    const sourceHeader = headers.filter({ hasText: from });
    const targetHeader = headers.filter({ hasText: to });
    const target = targetHeader.locator("xpath=..");
    const box = (await target.boundingBox())!;
    const clientY = box.y + box.height * 0.75;
    await sourceHeader.evaluate((node) => {
      const transfer = new DataTransfer();
      (window as unknown as { __testDrag?: DataTransfer }).__testDrag = transfer;
      node.dispatchEvent(
        new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
      );
    });
    await page.waitForTimeout(50);
    await target.evaluate(
      (node, y) => {
        const transfer = (window as unknown as { __testDrag?: DataTransfer })
          .__testDrag;
        node.dispatchEvent(
          new DragEvent("dragover", {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
            clientY: y,
          }),
        );
      },
      clientY,
    );
    await page.waitForTimeout(50);
    await target.evaluate(
      (node, y) => {
        const transfer = (window as unknown as { __testDrag?: DataTransfer })
          .__testDrag;
        node.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
            clientY: y,
          }),
        );
      },
      clientY,
    );
    await sourceHeader.evaluate((node) => {
      node.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
    });
  };
  await dragSection("Flags", "Card State");
  await expect
    .poll(async () => order(), { timeout: 3000 })
    .toEqual([
      "CARD STATE",
      "FLAGS",
      "DECKS",
      "NOTE TYPES",
      "TAGS",
    ]);

  // Tags starts collapsed and stays collapsed through a drag; the order
  // persists in this browser profile.
  await expect(headers.filter({ hasText: "Tags" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await dragSection("Tags", "Card State");
  await openBrowse();
  const reloaded = page
    .getByLabel("Browse filters")
    .locator("section > button[title^='Drag to reorder']");
  await expect
    .poll(
      async () =>
        (await reloaded.allInnerTexts()).map((text) =>
          text.replace(/[▾▸⠿]/g, "").trim(),
        ),
      { timeout: 3000 },
    )
    .toEqual(["CARD STATE", "TAGS", "FLAGS", "DECKS", "NOTE TYPES"]);
  await expect(
    reloaded.filter({ hasText: "Tags" }),
  ).toHaveAttribute("aria-expanded", "false");
});
