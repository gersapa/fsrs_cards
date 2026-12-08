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

test("the browse panel lists, searches, and filters cards", { tag: "@smoke" }, async ({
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
  const decks = (await (await request.get(`/v1/decks`)).json()) as Array<{
    preset_id: string;
  }>;
  const parentDeck = await request.post(`/v1/decks`, {
    data: { name: parentDeckName, preset_id: decks[0]!.preset_id },
  });
  expect(parentDeck.ok()).toBeTruthy();
  const parentDeckId = ((await parentDeck.json()) as { deck_id: string })
    .deck_id;
  const childDeckName = `child-${stamp}`;
  const childDeck = await request.post(`/v1/decks`, {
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
  // The last-used type survives between tests; choose Basic explicitly so the
  // note produces one card regardless of what ran earlier on this worker.
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  // Several stock types start with "Basic "; match only the plain Basic type.
  await picker
    .getByRole("option", { name: /^Basic (?!\+|with|\()/ })
    .click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Browse answer");
  await notes
    .getByRole("textbox", { name: "Tags" })
    .fill(`${tag}, nest-${stamp}::leaf`);
  await notes.getByRole("button", { name: "Save" }).click();

  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await expect(browse).toBeVisible();
  // Only the rendered window is in the DOM, so locate the new note by
  // searching for it instead of scanning the whole first page.
  const search = browse.getByLabel("Search cards");
  await search.fill(`front:${stamp}`);
  await search.press("Enter");
  const row = browse.locator("tbody tr", { hasText: front });
  await expect(row).toBeVisible();

  /** The newest note sorts last; scroll the window to the end to render it. */
  const revealRow = async () => {
    await expect(async () => {
      await browse
        .getByTestId("browse-table-wrap")
        .evaluate((node) => {
          node.scrollTop = node.scrollHeight;
        });
      await expect(row).toBeVisible();
    }).toPass({ timeout: 15_000 });
  };

  // Search by tag, then by field text, and show the empty state.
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
  await revealRow();

  // The sidebar deck filter writes the same query language.
  await browse
    .getByRole("button", { name: /^Default \(/ })
    .first()
    .click();
  await expect(browse.getByLabel("Search cards")).toHaveValue("deck:Default");
  await revealRow();

  // The editor starts hidden; selecting a row loads the note, and the toolbar
  // toggle reveals the pane.
  await browse.locator("tbody tr", { hasText: front }).click();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  await browse.getByRole("button", { name: "Show card editor pane" }).click();
  const editor = browse.getByTestId("browser-edit-card");
  await expect(editor).toBeVisible();
  // An explicit open puts the caret in the first field.
  await expect(
    editor.getByRole("textbox", { name: /front/i }),
  ).toBeFocused();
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
    /1 of \d+ cards? selected/,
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
  await expect(
    floating.getByRole("textbox", { name: /front/i }),
  ).toBeFocused();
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

  // Export and the Card properties menu close on Escape without closing the
  // window.
  await floating.getByRole("button", { name: /^Export/ }).click();
  const exportMenu = floating.getByRole("menu", { name: "Export format" });
  await expect(exportMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(exportMenu).toHaveCount(0);
  await expect(floating).toBeVisible();

  await floating.getByRole("button", { name: "Card properties" }).click();
  const propertiesMenu = floating.getByRole("menu", {
    name: "Card properties",
  });
  await expect(propertiesMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(propertiesMenu).toHaveCount(0);
  await expect(floating).toBeVisible();

  await floating.getByRole("button", { name: "Card properties" }).click();
  await floating.getByRole("menuitem", { name: /^Deck/ }).click();
  const deckPicker = page.getByRole("dialog", { name: "Choose deck" });
  await expect(deckPicker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(deckPicker).toHaveCount(0);
  // The properties menu returns on the Deck row instead of staying closed.
  await expect(propertiesMenu).toBeVisible();
  await expect(
    floating.getByRole("menuitem", { name: /^Deck/ }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(propertiesMenu).toHaveCount(0);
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
  await request.delete(`/v1/decks/${childDeckId}`);
  await request.delete(`/v1/decks/${parentDeckId}`);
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

  /** The newest note sorts last; scroll the window to the end to render it. */
  const revealRow = async () => {
    await expect(async () => {
      await browse
        .getByTestId("browse-table-wrap")
        .evaluate((node) => {
          node.scrollTop = node.scrollHeight;
        });
      await expect(row).toBeVisible();
    }).toPass({ timeout: 15_000 });
  };

  // Live is off by default: typing alone changes nothing until Enter.
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await revealRow();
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
  await revealRow();
  await search.fill("no-such-card-anywhere");
  await page.waitForTimeout(500);
  await expect(row).toBeVisible();
  await search.press("Enter");
  await expect(browse.getByText("No cards match this search.")).toBeVisible();
});

test("tag: matches tags, not matching field text", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const token = `zztag${stamp}`;
  const front = `Cardiac ${token} vignette`;
  const deck = ((await (await request.get("/v1/decks")).json()) as Array<{
    deck_id: string;
  }>)[0]!;
  const created = await request.post("/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: deck.deck_id,
      fields: { front, back: "Answer" },
      tags: ["cardiology"],
    },
  });
  expect(created.ok()).toBeTruthy();

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  const search = browse.getByLabel("Search cards");
  await search.fill(`tag:${token}`);
  await search.press("Enter");
  await expect(browse.getByText(front)).toHaveCount(0);
  await expect(browse.getByText("No cards match this search.")).toBeVisible();

  await search.fill(token);
  await search.press("Enter");
  await expect(browse.getByText(front)).toBeVisible();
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

