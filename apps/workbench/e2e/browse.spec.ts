import { expect, test } from "@playwright/test";

test("the browse panel lists, searches, and filters cards", async ({ page }) => {
  const stamp = Date.now();
  const front = `Browse card ${stamp}`;
  const tag = `browse-${stamp}`;

  await page.goto("/");
  await page
    .getByTestId("activity-bar")
    .getByRole("button", { name: "Library" })
    .click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Browse answer");
  await notes.getByRole("textbox", { name: "Tags" }).fill(tag);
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
    .getByRole("button", { name: "Default", exact: true })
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
  // Docked at the bottom, the editor spans the full table width.
  const tableBox = await browse.locator("table").boundingBox();
  const editorBox = await editor.boundingBox();
  expect(editorBox!.width).toBeGreaterThan(tableBox!.width - 20);
  await expect(browse.getByTestId("browse-selection")).toContainText(
    "1 of 1 card selected",
  );

  // The editor pane floats at the bottom, resizes, and collapses.
  await expect(browse.getByTestId("browse-editor-resizer")).toBeVisible();
  await browse.getByRole("button", { name: "Hide card editor" }).click();
  await expect(browse.getByTestId("browser-edit-card")).toHaveCount(0);
  await browse.getByRole("button", { name: "Show editor" }).click();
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
  await browse.getByRole("button", { name: "Save search…" }).click();
  const dialog = browse.getByRole("dialog", { name: "Save Search" });
  await dialog.getByLabel("Name").fill(savedName);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    browse.getByRole("button", { name: savedName, exact: true }),
  ).toBeVisible();

  // Ctrl appends AND, Shift appends OR, and Alt negates, as in Anki.
  await browse.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(search).toHaveValue("");
  await browse
    .getByRole("button", { name: "New", exact: true })
    .click({ modifiers: ["Control"] });
  await expect(search).toHaveValue("is:new");
  await browse
    .getByRole("button", { name: "Review", exact: true })
    .click({ modifiers: ["Shift"] });
  await expect(search).toHaveValue("(is:new or is:review)");
  await browse
    .getByRole("button", { name: "Learning", exact: true })
    .click({ modifiers: ["Alt"] });
  await expect(search).toHaveValue("(is:new or is:review) -is:learn");

  // The editor can leave the browser area as its own split pane.
  await browse.getByRole("button", { name: "Detach", exact: true }).click();
  const detached = page.getByTestId("notes-panel");
  await expect(detached).toBeVisible();
  await expect(detached.getByRole("textbox", { name: /front/i })).toHaveValue(
    front,
  );
  await expect(browse).toBeVisible();

  // The sidebar has its own filter box.
  await browse.getByLabel("Filter sidebar").fill("Default");
  await expect(
    browse.getByRole("button", { name: "Cloze", exact: true }),
  ).toHaveCount(0);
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
