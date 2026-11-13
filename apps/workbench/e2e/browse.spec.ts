import { expect, test, type Locator } from "@playwright/test";

import {
  openActivityPanel,
  openPanelFromSidebar,
} from "./support/activity";
import { expectFieldValue } from "./support/fields";

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "8000"}`;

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
  const settings = (await (await request.get(`${API}/v1/settings`)).json()) as {
    version: number;
  };
  const response = await request.patch(`${API}/v1/settings`, {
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

test("the browse panel lists, searches, and filters cards", async ({
  page,
  request,
}) => {
  // The shared library keeps growing across the suite; this end-to-end flow
  // covers listing, searching, filtering, the sidebar, and the editor.
  test.setTimeout(60_000);
  await resetBrowserEditorSetting(request);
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

  await openActivityPanel(page, "Browse", "Browse");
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

  // The editor starts hidden; selecting a row loads the note, and the toolbar
  // toggle reveals the pane.
  await browse.locator("tbody tr", { hasText: front }).click();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  await browse.getByRole("button", { name: "Show card editor pane" }).click();
  const editor = browse.getByTestId("browser-edit-card");
  await expect(editor).toBeVisible();
  await expectFieldValue(
    editor.getByRole("textbox", { name: /back/i }),
    "Browse answer",
  );
  // The embedded editor's own dialogs open over the browser, not as a blank scrim.
  await editor.getByRole("button", { name: "Open…", exact: true }).click();
  const openNote = browse.getByRole("dialog", { name: "Open note" });
  await expect(openNote).toBeVisible();
  await openNote.getByRole("button", { name: "Close open note" }).click();
  await editor.getByRole("button", { name: "Preview", exact: true }).click();
  const previewDialog = page.getByRole("dialog", { name: "Preview" });
  await expect(previewDialog).toBeVisible();
  const previewBox = (await previewDialog.boundingBox())!;
  const previewViewport = page.viewportSize()!;
  expect(Math.abs(previewBox.width - previewViewport.width * 0.8)).toBeLessThanOrEqual(
    2,
  );
  expect(
    Math.abs(previewBox.height - previewViewport.height * 0.8),
  ).toBeLessThanOrEqual(2);
  // The preview is portaled to the whole window, not centered in the docked
  // editor pane (which sits to the right of the sidebar).
  expect(
    Math.abs(
      previewBox.x + previewBox.width / 2 - previewViewport.width / 2,
    ),
  ).toBeLessThan(4);
  await page.keyboard.press("Escape");
  await expect(previewDialog).toHaveCount(0);
  // Docked at the bottom, the editor spans the full table viewport width.
  // The table itself may be wider than the viewport (fixed column widths).
  const tableAreaWidth = await browse
    .locator("table")
    .evaluate((element) => element.parentElement!.getBoundingClientRect().width);
  const editorBox = await editor.boundingBox();
  expect(editorBox!.width).toBeGreaterThan(tableAreaWidth - 20);
  // The open pane owns the space; no selection/action bar sits under the table.
  await expect(browse.getByTestId("browse-selection")).toHaveCount(0);

  // The editor pane floats at the bottom, resizes, and collapses.
  await expect(browse.getByTestId("browse-editor-resizer")).toBeVisible();
  await browse.getByRole("button", { name: "Hide card editor", exact: true }).click();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  // Collapsing the pane restores the selection bar with the selection intact.
  await expect(browse.getByTestId("browse-selection")).toContainText(
    "1 of 1 card selected",
  );
  // The browser's top bar always carries a restore control.
  await browse.getByRole("button", { name: "Show card editor pane" }).click();
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();
  await browse.getByRole("button", { name: "Hide card editor", exact: true }).click();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  // Edit in the selection bar is a second way back; its controls sit on its top bar.
  await browse.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();
  await expect(browse.getByTestId("browse-selection")).toHaveCount(0);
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

  // The open-in-window icon in the editor bar opens a floating, movable, resizable editor.
  await editor.getByRole("button", { name: "Open editor in a window" }).click();
  const floating = page.getByRole("dialog", { name: "Card editor window" });
  await expect(floating).toBeVisible();
  // The embedded pane steps aside while the floating editor is open.
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  await expectFieldValue(
    floating.getByRole("textbox", { name: /front/i }),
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

  // The editor's own windows open above the floating window, not behind it.
  await floating.getByRole("button", { name: "Field options" }).click();
  const fieldsDialog = page.getByRole("dialog", { name: /^Fields for / });
  await expect(fieldsDialog).toBeVisible();
  const layerZ = await page.evaluate(() => {
    const backdrop = document.querySelector('[class*="fieldsBackdrop"]');
    const layer = document.querySelector('[class*="windowLayer"]');
    return {
      dialog: backdrop ? Number(getComputedStyle(backdrop).zIndex) : NaN,
      window: layer ? Number(getComputedStyle(layer).zIndex) : NaN,
    };
  });
  expect(layerZ.dialog).toBeGreaterThan(layerZ.window);
  // Clicking through proves it is on top; a covered dialog would take no click.
  await fieldsDialog
    .getByRole("button", { name: "Close fields dialog" })
    .click();
  await expect(fieldsDialog).toHaveCount(0);
  // Escape closes the dialog, not the floating window.
  await floating.getByRole("button", { name: "Field options" }).click();
  await expect(fieldsDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fieldsDialog).toHaveCount(0);
  await expect(floating).toBeVisible();

  await floating.getByRole("button", { name: "Card type options" }).click();
  const cardsDialog = page.getByRole("dialog", { name: /^Card types for / });
  await expect(cardsDialog).toBeVisible();
  await cardsDialog
    .getByRole("button", { name: "Close card types dialog" })
    .click();
  await expect(cardsDialog).toHaveCount(0);
  await expect(floating).toBeVisible();

  // Export and the retention menu close on Escape without closing the window.
  await floating.getByRole("button", { name: /^Export/ }).click();
  const exportMenu = floating.getByRole("menu", { name: "Export format" });
  await expect(exportMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(exportMenu).toHaveCount(0);
  await expect(floating).toBeVisible();

  await floating
    .getByRole("button", { name: "Retention and priority" })
    .click();
  const retentionMenu = floating.getByRole("menu", {
    name: "Retention and priority",
  });
  await expect(retentionMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(retentionMenu).toHaveCount(0);
  await expect(floating).toBeVisible();

  // The in-place editor dialogs do the same.
  await floating.getByRole("button", { name: "Preview", exact: true }).click();
  const windowPreview = page.getByRole("dialog", { name: "Preview" });
  await expect(windowPreview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(windowPreview).toHaveCount(0);
  await expect(floating).toBeVisible();

  await floating
    .getByRole("button", { name: "New deck", exact: true })
    .click();
  const newDeckDialog = floating.getByRole("dialog", { name: "New deck" });
  await expect(newDeckDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(newDeckDialog).toHaveCount(0);
  await expect(floating).toBeVisible();

  await floating.getByRole("button", { name: "Open…", exact: true }).click();
  const openNoteDialog = floating.getByRole("dialog", { name: "Open note" });
  await expect(openNoteDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(openNoteDialog).toHaveCount(0);
  await expect(floating).toBeVisible();

  await floating
    .getByRole("button", { name: "Note type", exact: true })
    .click();
  const typePicker = floating.getByRole("dialog", {
    name: "Choose Note Type",
  });
  await expect(typePicker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(typePicker).toHaveCount(0);
  await expect(floating).toBeVisible();

  // × and Escape honor the unsaved-changes confirmation.
  await floating.getByRole("textbox", { name: /front/i }).fill(`${front} edit`);
  await floating
    .getByRole("button", { name: "Close card editor window" })
    .click();
  const confirmClose = floating.getByRole("dialog", {
    name: "Close without saving",
  });
  await expect(confirmClose).toBeVisible();
  await expect(floating).toBeVisible();
  await confirmClose.getByRole("button", { name: "Keep editing" }).click();
  await expect(confirmClose).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(confirmClose).toBeVisible();
  await confirmClose
    .getByRole("button", { name: "Discard and close" })
    .click();
  await expect(floating).toHaveCount(0);
  await expect(browse).toBeVisible();
  // Closing returns to the browser on the same card, with its row focused.
  await expect(row).toBeFocused();
  // Closing the floating editor restores the embedded pane that it collapsed.
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();

  // The blue toolbar button opens the same window with the current note;
  // a clean editor closes with Escape.
  await browse.getByTestId("browse-editor-window").click();
  await expect(page.getByRole("dialog", { name: "Card editor window" })).toBeVisible();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Card editor window" })).toHaveCount(0);
  await expect(browse.getByTestId("browser-edit-card")).toBeVisible();

  // Right-clicking a header opens the Anki-style column chooser.
  await browse
    .getByRole("columnheader", { name: "Sort Field" })
    .click({ button: "right" });
  const columnMenu = page.getByTestId("browse-column-menu");
  await columnMenu
    .getByRole("menuitemcheckbox", { name: "State", exact: true })
    .click();
  await expect(browse.getByRole("columnheader", { name: /State/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(columnMenu).toHaveCount(0);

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

  // Ctrl toggles inclusion, Shift selects the rendered range, Alt excludes.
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
  const newRow = filters.getByRole("button", { name: /^New \(/ });
  const learningRow = filters.getByRole("button", { name: /^Learning \(/ });
  const reviewRow = filters.getByRole("button", { name: /^Review \(/ });
  await newRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("is:new");
  await expect(newRow).toHaveAttribute("aria-pressed", "true");
  await reviewRow.click({ modifiers: ["Shift"] });
  // The Windows-style range includes Learning, between New and Review.
  await expect(search).toHaveValue("(is:new or is:learn or is:review)");
  await expect(newRow).toHaveAttribute("aria-pressed", "true");
  await expect(learningRow).toHaveAttribute("aria-pressed", "true");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "true");
  await learningRow.click({ modifiers: ["Alt"] });
  await expect(search).toHaveValue("(is:new or is:review) -is:learn");
  await expect(learningRow).toHaveAttribute("aria-pressed", "mixed");

  // The sidebar has its own filter box.
  const sidebarFilter = browse.getByLabel("Filter sidebar");
  await sidebarFilter.fill("Default");
  await expect(
    browse.getByRole("button", { name: /^Cloze \(/ }),
  ).toHaveCount(0);

  // Enter expands matching sections and nested parents down to the match.
  const tagsToggle = filters.getByRole("button", { name: /Tags section$/ });
  await expect(tagsToggle).toHaveAttribute("aria-expanded", "false");
  await sidebarFilter.fill(`nest-${stamp}::leaf`);
  await expect(tagsToggle).toHaveAttribute("aria-expanded", "false");
  await sidebarFilter.press("Enter");
  await expect(tagsToggle).toHaveAttribute("aria-expanded", "true");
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
  ).toHaveCSS("color", "rgb(181, 181, 181)");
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

  await openActivityPanel(page, "Browse", "Browse");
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

test("the browse activity opens and focuses one panel from the sidebar", async ({
  page,
}) => {
  await page.goto("/");
  const sidebar = page.getByTestId("contextual-sidebar");
  const browseButton = page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true });

  await browseButton.click();
  await expect(sidebar).toBeVisible();
  await expect(
    sidebar.getByRole("heading", { name: "Browse", exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("browse-panel")).toHaveCount(0);
  await expect(page.getByTestId("welcome-panel")).toBeVisible();

  await openPanelFromSidebar(page, "Browse");
  await expect(page.getByTestId("browse-panel")).toHaveCount(1);

  await openPanelFromSidebar(page, "Browse");
  await expect(page.getByTestId("browse-panel")).toHaveCount(1);

  await browseButton.click();
  await expect(sidebar).toBeHidden();
  await expect(page.getByTestId("browse-panel")).toHaveCount(1);
});

test("sidebar filter sections drag into a new order and remember it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1024 });
  const openBrowse = async () => {
    await page.goto("/");
    await openActivityPanel(page, "Browse", "Browse");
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
  const headers = filters.locator("[data-browse-section-title]");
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
    const target = targetHeader.locator("xpath=ancestor::section[1]");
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
  await expect(
    filters.getByRole("button", { name: /Tags section$/ }),
  ).toHaveAttribute("aria-expanded", "false");
  await dragSection("Tags", "Card State");
  await openBrowse();
  const reopened = page.getByLabel("Browse filters");
  const reloaded = reopened.locator("[data-browse-section-title]");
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
    reopened.getByRole("button", { name: /Tags section$/ }),
  ).toHaveAttribute("aria-expanded", "false");
});

test("section titles reset the search and pin to the full collection", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  for (const letter of ["A", "B"]) {
    const created = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: defaultDeck.deck_id,
        fields: { front: `Reset ${letter} ${stamp}`, back: "Answer" },
        tags: [],
      },
    });
    expect(created.ok()).toBeTruthy();
  }

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const filters = browse.getByLabel("Browse filters");
  const search = browse.getByLabel("Search cards");
  const resetTitle = filters.getByRole("button", {
    name: "Flags: show all cards",
  });
  const flagsToggle = filters.getByRole("button", { name: /Flags section$/ });

  // The clickable title shows a pointer; the grip shows the drag affordance.
  await expect(resetTitle).toHaveCSS("cursor", "pointer");
  await expect(resetTitle.locator("span")).toHaveCSS("cursor", "grab");

  await search.fill(String(stamp));
  await search.press("Enter");
  await expect(search).toHaveValue(String(stamp));

  // A title click clears the typed query and returns to the whole collection.
  await resetTitle.click();
  await expect(search).toHaveValue("");

  // With nothing to clear, a title click is inert: it neither changes the query
  // nor collapses the section.
  await expect(flagsToggle).toHaveAttribute("aria-expanded", "true");
  await resetTitle.click();
  await expect(flagsToggle).toHaveAttribute("aria-expanded", "true");
  await expect(search).toHaveValue("");

  // The chevron is the only control that collapses a section; it never clears.
  await search.fill(String(stamp));
  await search.press("Enter");
  await flagsToggle.click();
  await expect(flagsToggle).toHaveAttribute("aria-expanded", "false");
  await expect(search).toHaveValue(String(stamp));

  // A title click also releases the pinned scope.
  await browse.getByTestId("browse-pin-search").click();
  await expect(browse.getByTestId("browse-pin-bar")).toBeVisible();
  await filters.getByRole("button", { name: "Tags: show all cards" }).click();
  await expect(browse.getByTestId("browse-pin-bar")).toHaveCount(0);
  await expect(search).toHaveValue("");
});

test("Untagged selects notes with no tags and inverts with Alt", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  for (const [letter, tags] of [
    ["A", [`untagged-check-${stamp}`]],
    ["B", []],
  ] as const) {
    const created = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: defaultDeck.deck_id,
        fields: { front: `No tag ${letter} ${stamp}`, back: "Answer" },
        tags: [...tags],
      },
    });
    expect(created.ok()).toBeTruthy();
  }

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const filters = browse.getByLabel("Browse filters");
  const search = browse.getByLabel("Search cards");
  const row = (letter: string) =>
    browse.locator("tbody tr", { hasText: `No tag ${letter} ${stamp}` });

  await search.fill(String(stamp));
  await search.press("Enter");
  await expect(row("A")).toBeVisible();
  await expect(row("B")).toBeVisible();

  // Tags starts collapsed; the row lives above the tag tree.
  await filters.getByRole("button", { name: /Tags section$/ }).click();
  const untagged = filters.getByRole("button", {
    name: "Untagged",
    exact: true,
  });
  await untagged.click();
  await expect(search).toHaveValue("-tag:*");
  await expect(untagged).toHaveAttribute("aria-pressed", "true");

  // Ctrl-click ANDs the filter so the seeded rows stay deterministic.
  await filters.getByRole("button", { name: "Flags: show all cards" }).click();
  await search.fill(String(stamp));
  await search.press("Enter");
  await untagged.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue(`-tag:* ${stamp}`);
  await expect(row("B")).toBeVisible();
  await expect(row("A")).toHaveCount(0);

  // Alt-click means "has at least one tag", not a double negation.
  await filters.getByRole("button", { name: "Flags: show all cards" }).click();
  await search.fill(String(stamp));
  await search.press("Enter");
  await untagged.click({ modifiers: ["Alt"] });
  await expect(search).toHaveValue(`tag:* ${stamp}`);
  await expect(untagged).toHaveAttribute("aria-pressed", "mixed");
  await expect(untagged.locator("span").last()).toHaveCSS(
    "text-decoration-line",
    "line-through",
  );
  await expect(row("A")).toBeVisible();
  await expect(row("B")).toHaveCount(0);
});

test("facet rows build a multi-select filter", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  const filters = browse.getByLabel("Browse filters");
  const search = browse.getByLabel("Search cards");
  const newRow = filters.getByRole("button", { name: /^New \(/ });
  const learningRow = filters.getByRole("button", { name: /^Learning \(/ });
  const reviewRow = filters.getByRole("button", { name: /^Review \(/ });
  const suspendedRow = filters.getByRole("button", { name: /^Suspended \(/ });

  // Ctrl toggles individual values; values in one section OR.
  await newRow.click({ modifiers: ["Control"] });
  await reviewRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("(is:new or is:review)");
  await expect(newRow).toHaveAttribute("aria-pressed", "true");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "true");

  // Ctrl again removes a value.
  await newRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("is:review");
  await expect(newRow).toHaveAttribute("aria-pressed", "false");

  // Alt excludes; Ctrl on an excluded value moves it to included.
  await suspendedRow.click({ modifiers: ["Alt"] });
  await expect(search).toHaveValue("is:review -is:suspended");
  await expect(suspendedRow).toHaveAttribute("aria-pressed", "mixed");
  await suspendedRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("(is:review or is:suspended)");
  await expect(suspendedRow).toHaveAttribute("aria-pressed", "true");

  // A plain click starts over.
  await learningRow.click();
  await expect(search).toHaveValue("is:learn");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "false");

  // Typed facet terms re-derive the checks, including another section.
  await search.fill("(is:new or is:review) deck:Default");
  await search.press("Enter");
  await expect(newRow).toHaveAttribute("aria-pressed", "true");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "true");
  await expect(
    // The row omits the count when the deck is empty; tolerate both forms.
    filters.getByRole("button", { name: /^Default( \(\d+\))?$/ }),
  ).toHaveAttribute("aria-pressed", "true");

  // Opaque text survives a facet click.
  await search.fill("prop:lapses>=2");
  await search.press("Enter");
  await newRow.click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("is:new prop:lapses>=2");

  // Shift replaces the section's selection with the rendered range and keeps
  // the anchor for a second Shift-click.
  await browse.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(search).toHaveValue("");
  await newRow.click({ modifiers: ["Control"] });
  await suspendedRow.click({ modifiers: ["Shift"] });
  await expect(search).toHaveValue(
    "(is:new or is:learn or is:review or is:suspended)",
  );
  await expect(learningRow).toHaveAttribute("aria-pressed", "true");
  await expect(reviewRow).toHaveAttribute("aria-pressed", "true");
  await newRow.click({ modifiers: ["Shift"] });
  await expect(search).toHaveValue("is:new");

  // A Shift-click in another section adds only the target.
  await filters
    .getByRole("button", { name: /^Default( \(\d+\))?$/ })
    .click({ modifiers: ["Shift"] });
  await expect(search).toHaveValue("is:new deck:Default");
  await expect(
    // The row omits the count when the deck is empty; tolerate both forms.
    filters.getByRole("button", { name: /^Default( \(\d+\))?$/ }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("selected cards drag onto flags, decks, and tags", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  const targetName = `Drag target ${stamp}`;
  const targetDeck = await request.post(`${API}/v1/decks`, {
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
    const created = await request.post(`${API}/v1/notes`, {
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
      const response = await request.get(`${API}/v1/cards/${cardIds[0]}/flag`);
      return ((await response.json()) as { flag: number }).flag;
    })
    .toBe(4);
  const untouched = await request.get(`${API}/v1/cards/${cardIds[1]}/flag`);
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
    const note = await request.get(`${API}/v1/notes/${noteId}`);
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
  const stillBlue = await request.get(`${API}/v1/cards/${cardIds[0]}/flag`);
  expect(((await stillBlue.json()) as { flag: number }).flag).toBe(4);
});

test("drag confirmation, undo, redo, and keyboard history", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
    name: string;
    preset_id: string;
  }>;
  const defaultDeck = decks.find((deck) => deck.name === "Default") ?? decks[0]!;
  const targetName = `Confirm target ${stamp}`;
  const targetDeck = await request.post(`${API}/v1/decks`, {
    data: { name: targetName, preset_id: defaultDeck.preset_id },
  });
  expect(targetDeck.ok()).toBeTruthy();
  const tag = `confirmtag${stamp}`;

  const seeded: Array<{
    note_id: string;
    cards: Array<{ card_id: string }>;
  }> = [];
  for (const [index, letter] of ["A", "B", "C"].entries()) {
    const created = await request.post(`${API}/v1/notes`, {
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
  await request.put(`${API}/v1/cards/${cardIds[0]}/flag`, {
    data: { flag: 1 },
  });
  await request.put(`${API}/v1/cards/${cardIds[1]}/flag`, {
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
      (await (await request.get(`${API}/v1/notes/${noteId}`)).json()) as {
        deck_id: string;
      }
    ).deck_id;
  const flags = async () =>
    Promise.all(
      cardIds.map(async (cardId) =>
        (
          (await (
            await request.get(`${API}/v1/cards/${cardId}/flag`)
          ).json()) as { flag: number }
        ).flag,
      ),
    );
  const tagsOf = async (noteId: string) =>
    (
      (await (await request.get(`${API}/v1/notes/${noteId}`)).json()) as {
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

test("search controls carry short tooltips and gate semantic availability", async ({
  page,
}) => {
  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: false,
        model_id: null,
        dimension: null,
        indexed: 0,
        total: 0,
        stale: 0,
        coverage: 0,
      },
    }),
  );
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();

  await expect(
    browse.getByRole("button", { name: "Search", exact: true }),
  ).toHaveAttribute("title", "Search now (Enter)");
  await expect(
    browse.getByRole("button", { name: "Clear", exact: true }),
  ).toHaveAttribute("title", "Clear the search");
  await expect(
    browse.getByRole("button", { name: "Live search" }),
  ).toHaveAttribute("title", /Live search/);

  const meaning = browse.getByLabel("Search by meaning");
  await expect(meaning).toBeDisabled();
  await expect(meaning).toHaveAttribute(
    "placeholder",
    "Semantic search unavailable",
  );
});

test("the search field split is draggable, keyboard-adjustable, and remembered", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  const handle = browse.getByTestId("browse-search-split");
  const keyword = browse.getByLabel("Search cards");
  const meaning = browse.getByLabel("Search by meaning");

  await expect(handle).toBeVisible();
  await expect(handle).toHaveAttribute("aria-valuenow", "50");
  await expect(
    browse.getByRole("button", { name: "Search", exact: true }),
  ).toHaveText("Go");

  const keywordBefore = (await keyword.boundingBox())!;
  const meaningBefore = (await meaning.boundingBox())!;
  const stripe = (await handle.boundingBox())!;
  const x = stripe.x + stripe.width / 2;
  const y = stripe.y + stripe.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  await page.mouse.up();

  await expect
    .poll(async () => (await keyword.boundingBox())?.width ?? 0)
    .toBeGreaterThan(keywordBefore.width + 20);
  await expect
    .poll(async () => (await meaning.boundingBox())?.width ?? 0)
    .toBeLessThan(meaningBefore.width - 20);
  await expect
    .poll(async () => Number(await handle.getAttribute("aria-valuenow")))
    .toBeGreaterThan(50);
  const draggedValue = Number(await handle.getAttribute("aria-valuenow"));

  // The divider is keyboard-adjustable and saves the new split.
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  const keyboardValue = Number(await handle.getAttribute("aria-valuenow"));
  expect(keyboardValue).toBeLessThan(draggedValue);

  await page.reload();
  const reloaded = page.getByTestId("browse-panel");
  await expect(reloaded.getByTestId("browse-search-split")).toHaveAttribute(
    "aria-valuenow",
    String(keyboardValue),
  );
});

test("the meaning field indexes, filters the table, and leaves the sidebar live", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deckId = decks[0]!.deck_id;
  const createNote = async (front: string) => {
    const created = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Answer ${front}` },
      },
    });
    expect(created.ok()).toBeTruthy();
    return (await created.json()) as {
      note_id: string;
      cards: Array<{ card_id: string }>;
    };
  };
  const targetFront = `Semantic browse target ${stamp}`;
  const otherFront = `Semantic browse other ${stamp}`;
  const target = await createNote(targetFront);
  await createNote(otherFront);
  let indexed = 0;

  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed,
        total: 2,
        stale: 2 - indexed,
        coverage: indexed / 2,
      },
    }),
  );
  await page.route("**/v1/retrieval/search", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            note_id: target.note_id,
            deck_id: deckId,
            note_type: "basic",
            fields: { front: targetFront, back: `Answer ${targetFront}` },
            tags: [],
            score: 0.93,
          },
        ],
        indexed: 2,
        total: 2,
        coverage: 1,
      },
    }),
  );
  await page.route("**/v1/retrieval/index", (route) => {
    indexed = 2;
    return route.fulfill({
      json: {
        processed: 2,
        indexed: 2,
        total: 2,
        remaining: 0,
        model_id: "test",
      },
    });
  });

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse.locator("tbody tr", { hasText: targetFront })).toHaveCount(
    1,
  );
  await expect(browse.locator("tbody tr", { hasText: otherFront })).toHaveCount(
    1,
  );

  const meaning = browse.getByLabel("Search by meaning");
  await expect(meaning).toBeEnabled();
  await meaning.fill("semantic question");
  await meaning.press("Enter");
  await expect(browse).toContainText("Semantic index: 0/2");
  await browse.getByRole("button", { name: "Index now" }).click();
  await expect(browse).not.toContainText("Semantic index: 0/2");
  await expect(browse.locator("tbody tr", { hasText: targetFront })).toHaveCount(
    1,
  );
  await expect(browse.locator("tbody tr", { hasText: otherFront })).toHaveCount(
    0,
  );

  // The tree stays live: a deck click edits the grammar layer, not the meaning.
  const deckFilter = browse
    .getByRole("button", { name: /^Default \(/ })
    .first();
  await expect(deckFilter).not.toHaveAttribute("aria-disabled", "true");
  await deckFilter.click();
  await expect(meaning).toHaveValue("semantic question");
  await expect(browse.getByLabel("Search cards")).toHaveValue("deck:Default");
  await expect(browse.locator("tbody tr", { hasText: targetFront })).toHaveCount(
    1,
  );

  await browse.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(meaning).toHaveValue("");
  await expect(browse.locator("tbody tr", { hasText: otherFront })).toHaveCount(
    1,
  );
});

test("meaning ranking applies the configured limit and grammar scope", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deckId = decks[0]!.deck_id;
  const createNote = async (front: string) => {
    const created = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Answer ${front}` },
      },
    });
    expect(created.ok()).toBeTruthy();
    return (await created.json()) as { note_id: string };
  };
  const zebraFront = `Zebra semantic ${stamp}`;
  const alphaFront = `Alpha semantic ${stamp}`;
  const zebra = await createNote(zebraFront);
  const alpha = await createNote(alphaFront);

  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed: 2,
        total: 2,
        stale: 0,
        coverage: 1,
      },
    }),
  );
  const bodies: Array<Record<string, unknown>> = [];
  await page.route("**/v1/retrieval/search", (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    bodies.push(body);
    const threshold =
      typeof body.min_score === "number" ? body.min_score : undefined;
    const items = [
      {
        note_id: zebra.note_id,
        deck_id: deckId,
        note_type: "basic",
        fields: { front: zebraFront, back: `Answer ${zebraFront}` },
        tags: [],
        score: 0.9,
      },
      {
        note_id: alpha.note_id,
        deck_id: deckId,
        note_type: "basic",
        fields: { front: alphaFront, back: `Answer ${alphaFront}` },
        tags: [],
        score: 0.4,
      },
    ].filter((item) => threshold === undefined || item.score >= threshold);
    return route.fulfill({
      json: { items, indexed: 2, total: 2, coverage: 1 },
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({
        semanticLimit: 50,
        minSimilarity: 0,
        pageSize: 100,
        indexBatchSize: 100,
      }),
    );
  });

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");

  const meaning = browse.getByLabel("Search by meaning");
  await meaning.fill("semantic ranking");
  await meaning.press("Enter");
  const rows = browse.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(zebraFront);
  await expect(rows.first()).toContainText("#1 · 90%");
  await expect(rows.nth(1)).toContainText(alphaFront);
  await expect(rows.nth(1)).toContainText("#2 · 40%");
  await expect
    .poll(() => bodies.at(-1))
    .toMatchObject({ limit: 50, filter: "", query: "semantic ranking" });

  // The tree edits the grammar layer; the meaning stays and the retrieval
  // filter becomes that grammar.
  await browse
    .getByRole("button", { name: /^Default \(/ })
    .first()
    .click();
  await expect(meaning).toHaveValue("semantic ranking");
  await expect(browse.getByLabel("Search cards")).toHaveValue("deck:Default");
  await expect.poll(() => bodies.at(-1)?.filter).toBe("deck:Default");
});

test("minimum similarity hides weak semantic matches", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deckId = decks[0]!.deck_id;
  const createNote = async (front: string) => {
    const created = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Answer ${front}` },
      },
    });
    expect(created.ok()).toBeTruthy();
    return (await created.json()) as { note_id: string };
  };
  const strongFront = `Strong semantic ${stamp}`;
  const weakFront = `Weak semantic ${stamp}`;
  const strong = await createNote(strongFront);
  const weak = await createNote(weakFront);

  await page.route("**/v1/retrieval/status", (route) =>
    route.fulfill({
      json: {
        available: true,
        model_id: "test",
        dimension: 384,
        indexed: 2,
        total: 2,
        stale: 0,
        coverage: 1,
      },
    }),
  );
  let lastBody: Record<string, unknown> = {};
  await page.route("**/v1/retrieval/search", (route) => {
    lastBody = (route.request().postDataJSON() ?? {}) as Record<
      string,
      unknown
    >;
    const threshold =
      typeof lastBody.min_score === "number" ? lastBody.min_score : undefined;
    const items = [
      {
        note_id: strong.note_id,
        deck_id: deckId,
        note_type: "basic",
        fields: { front: strongFront, back: `Answer ${strongFront}` },
        tags: [],
        score: 0.9,
      },
      {
        note_id: weak.note_id,
        deck_id: deckId,
        note_type: "basic",
        fields: { front: weakFront, back: `Answer ${weakFront}` },
        tags: [],
        score: 0.3,
      },
    ].filter((item) => threshold === undefined || item.score >= threshold);
    return route.fulfill({
      json: { items, indexed: 2, total: 2, coverage: 1 },
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({
        semanticLimit: 30,
        minSimilarity: 50,
        pageSize: 100,
        indexBatchSize: 100,
      }),
    );
  });

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  const meaning = browse.getByLabel("Search by meaning");
  await meaning.fill("semantic threshold");
  await meaning.press("Enter");

  const rows = browse.locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(strongFront);
  await expect(rows.first()).toContainText("#1 · 90%");
  expect(lastBody.min_score).toBe(0.5);
});

test("a pinned filter survives clearing and scopes the next search", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const tag = `pinned-${stamp}`;
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const deckId = decks[0]!.deck_id;
  const createNote = async (front: string, noteTag: string) => {
    const created = await request.post(`${API}/v1/notes`, {
      data: {
        note_type: "basic",
        deck_id: deckId,
        fields: { front, back: `Answer ${front}` },
        tags: [noteTag],
      },
    });
    expect(created.ok()).toBeTruthy();
  };
  const matchedFront = `Pinned alpha ${stamp}`;
  const otherFront = `Pinned beta ${stamp}`;
  await createNote(matchedFront, tag);
  await createNote(otherFront, `other-${stamp}`);

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Browse", exact: true })
    .click();
  await openPanelFromSidebar(page, "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");

  await search.fill(`tag:${tag}`);
  await search.press("Enter");
  await expect(browse.locator("tbody tr", { hasText: matchedFront })).toHaveCount(
    1,
  );
  await browse.getByTestId("browse-pin-search").click();
  await expect(browse.getByTestId("browse-pin-search")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(search).toHaveValue("");
  await expect(browse.getByTestId("browse-pin-bar")).toContainText("Pinned:");
  await expect(browse.getByTestId("browse-pin-bar")).toContainText(
    `tag:${tag}`,
  );
  await expect(browse.locator("tbody tr", { hasText: matchedFront })).toHaveCount(
    1,
  );
  await expect(browse.locator("tbody tr", { hasText: otherFront })).toHaveCount(
    0,
  );

  // Text typed while pinned is ANDed with the pin.
  await search.fill("Pinned alpha");
  await search.press("Enter");
  await expect(browse.locator("tbody tr", { hasText: matchedFront })).toHaveCount(
    1,
  );

  // Clear removes only the text; the pinned rows stay.
  await browse.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(browse.locator("tbody tr", { hasText: matchedFront })).toHaveCount(
    1,
  );

  // The pin is remembered across a reload.
  await page.reload();
  const reloaded = page.getByTestId("browse-panel");
  await expect(reloaded).toBeVisible();
  await expect(reloaded.getByTestId("browse-pin-bar")).toContainText(
    `tag:${tag}`,
  );
  await expect(
    reloaded.locator("tbody tr", { hasText: matchedFront }),
  ).toHaveCount(1);

  // Unpin returns the filter to the box; a second Clear widens to all cards.
  await reloaded.getByTestId("browse-pin-search").click();
  await expect(
    reloaded.getByRole("searchbox", { name: "Search cards" }),
  ).toHaveValue(`tag:${tag}`);
  await expect(
    reloaded.locator("tbody tr", { hasText: matchedFront }),
  ).toHaveCount(1);
  await reloaded.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(
    reloaded.locator("tbody tr", { hasText: matchedFront }),
  ).toHaveCount(1);
  await expect(
    reloaded.locator("tbody tr", { hasText: otherFront }),
  ).toHaveCount(1);

  // A sidebar click while pinned changes the pin, not the search box.
  const reloadedSearch = reloaded.getByRole("searchbox", {
    name: "Search cards",
  });
  await reloadedSearch.fill(`tag:${tag}`);
  await reloadedSearch.press("Enter");
  await reloaded.getByTestId("browse-pin-search").click();
  await expect(reloadedSearch).toHaveValue("");
  await reloaded
    .getByRole("button", { name: /^Default \(/ })
    .first()
    .click();
  await expect(reloaded.getByTestId("browse-pin-bar")).toContainText(
    "deck:Default",
  );
  await expect(reloadedSearch).toHaveValue("");
  await expect(
    reloaded.locator("tbody tr", { hasText: otherFront }),
  ).toHaveCount(1);
});

test("the pager lives in the top toolbar and moves pages", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const stamp = Date.now();
  const decks = (await (await request.get(`${API}/v1/decks`)).json()) as Array<{
    deck_id: string;
  }>;
  const front = `Pager card ${stamp}`;
  const created = await request.post(`${API}/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: decks[0]!.deck_id,
      fields: { front, back: "Pager answer" },
    },
  });
  expect(created.ok()).toBeTruthy();
  const seeded = (await (
    await request.get(
      `${API}/v1/browser/cards?query=${encodeURIComponent(`front:${stamp}`)}&sort=sort_field&direction=asc&limit=1&offset=0`,
    )
  ).json()) as { items: Array<Record<string, unknown>> };
  expect(seeded.items.length).toBeGreaterThan(0);
  const template = seeded.items[0]!;
  const cardId = (index: number) =>
    `${String(template.card_id).slice(0, -12)}${(index + 1)
      .toString(16)
      .padStart(12, "0")}`;

  await page.addInitScript(() => {
    localStorage.setItem(
      "fsrs-cards.search.v1",
      JSON.stringify({ pageSize: 50 }),
    );
  });
  // A synthetic three-page result proves the pager's placement and handlers
  // without growing the shared library past the other tests' page size.
  await page.route("**/v1/browser/cards**", async (route) => {
    const url = new URL(route.request().url());
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 50);
    const total = 120;
    const count = Math.max(0, Math.min(limit, total - offset));
    await route.fulfill({
      json: {
        items: Array.from({ length: count }, (_, index) => ({
          ...template,
          card_id: cardId(offset + index),
        })),
        limit,
        offset,
        total,
      },
    });
  });

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const pager = browse.getByTestId("browse-pager");
  await expect(pager).toBeVisible();
  await expect(browse).toContainText("1–50 of 120");
  const previous = pager.getByRole("button", { name: "Previous" });
  const next = pager.getByRole("button", { name: "Next" });
  await expect(previous).toBeDisabled();

  await next.click();
  await expect(browse).toContainText("51–100 of 120");
  await expect(previous).toBeEnabled();

  await next.click();
  await expect(browse).toContainText("101–120 of 120");
  await expect(next).toBeDisabled();
});
