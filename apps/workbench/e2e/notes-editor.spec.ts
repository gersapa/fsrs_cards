import { writeFileSync } from "node:fs";

import { expect, test, type Locator } from "@playwright/test";

async function chooseNoteType(notes: Locator, name: string) {
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: new RegExp(`^${name}`) }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(picker).toHaveCount(0);
}

test("the notes editor previews fields and edits card options", async ({ page }) => {
  const front = `Editor question ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await expect(notes).toBeVisible();
  await expect(notes.getByLabel("Deck filter")).toHaveCount(0);

  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Preview answer");
  await expect(preview.getByRole("tab", { name: "Front" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(preview.getByRole("tab", { name: "Back" })).toBeVisible();
  await expect(preview.getByText(front)).toBeVisible();
  await expect(preview.getByText("Preview answer")).toHaveCount(0);
  await preview.getByRole("tab", { name: "Back" }).click();
  await expect(preview.getByText("Preview answer")).toBeVisible();
  await preview.getByRole("tab", { name: "Front" }).click();

  const resize = notes.getByRole("separator", { name: "Resize preview" });
  const before = await preview.boundingBox();
  const handle = await resize.boundingBox();
  await page.mouse.move(handle!.x + 2, handle!.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle!.x + 140, handle!.y + 10);
  await page.mouse.up();
  const after = await preview.boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 20);

  const paneToggle = notes.getByRole("button", { name: "Toggle preview pane" });
  await paneToggle.click();
  await expect(preview).toHaveCount(0);
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();
  await paneToggle.click();
  await expect(preview).toBeVisible();
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();

  await notes.getByRole("button", { name: "Retention and priority" }).click();
  await notes.getByRole("menuitemradio", { name: /Very high/ }).click();
  await expect(notes.getByTestId("note-action-status")).toContainText(
    "Priority: Very high",
  );
  const statusBox = await notes.getByTestId("note-action-status").boundingBox();
  const menuBox = await notes
    .getByRole("button", { name: "Retention and priority" })
    .boundingBox();
  // The status text sits on the same line as the retention control it describes;
  // the remaining buttons may wrap below at narrow editor widths.
  const statusCenter = statusBox!.y + statusBox!.height / 2;
  const menuCenter = menuBox!.y + menuBox!.height / 2;
  expect(Math.abs(statusCenter - menuCenter)).toBeLessThan(1.5);

  await notes.getByRole("button", { name: "Retention and priority" }).click();
  await notes.getByRole("menuitemradio", { name: "85%", exact: true }).click();
  await expect(notes.getByTestId("note-action-status")).toContainText(
    "Retention: 85%",
  );

  await notes.getByRole("button", { name: "Field options" }).click();
  const fieldsDialog = page.getByRole("dialog", { name: "Fields for Basic" });
  await expect(fieldsDialog).toBeVisible();
  await fieldsDialog.getByRole("button", { name: /front/ }).click();
  // An unset description stays empty; the per-field hint is only a placeholder.
  await expect(fieldsDialog.getByLabel("Description")).toHaveValue("");
  await expect(fieldsDialog.getByLabel("Description")).toHaveAttribute(
    "placeholder",
    /Question or prompt/,
  );
  await expect(fieldsDialog.getByRole("button", { name: "Add" })).toBeEnabled();
  await fieldsDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(fieldsDialog).toHaveCount(0);

  await notes.getByRole("button", { name: "Card type options" }).click();
  const cardsDialog = page.getByRole("dialog", { name: "Card types for Basic" });
  await expect(cardsDialog).toBeVisible();
  await expect(cardsDialog.getByRole("textbox", { name: "Front template" })).toHaveValue(
    "{{front}}",
  );
  await cardsDialog
    .getByRole("tablist", { name: "Template editor" })
    .getByRole("tab", { name: "Back" })
    .click();
  await expect(cardsDialog.getByRole("textbox", { name: "Back template" })).toHaveValue(
    "{{back}}",
  );
  await cardsDialog.getByRole("button", { name: "Close card types dialog" }).click();

  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByLabel("Note type")).toBeEnabled();
  await expect(preview.getByText(front)).toBeVisible();

  await notes.getByRole("button", { name: "Card type options" }).click();
  await expect(cardsDialog.getByText("Saved cards")).toBeVisible();
  await expect(cardsDialog.getByRole("button", { name: "Delete card" })).toBeVisible();
  await cardsDialog.getByRole("button", { name: "Close card types dialog" }).click();

  await notes.getByRole("button", { name: "Open…", exact: true }).click();
  await notes.getByLabel("Search notes").fill(front);
  await notes.getByRole("button", { name: new RegExp(front) }).click();
  await expect(notes.getByRole("textbox", { name: /front/i })).toHaveValue(front);
});

test("the cloze editor generates preview cards and inserts cloze markers", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Cloze");
  const text = notes.getByRole("textbox", { name: /text/i });
  await text.fill("The powerhouse of the cell is the .");
  await text.evaluate((element) => {
    const input = element as HTMLTextAreaElement;
    input.setSelectionRange(34, 34);
  });
  await notes.getByLabel("Cloze number").selectOption("2");
  await notes.getByRole("button", { name: "Cloze", exact: true }).click();
  await expect(notes.getByRole("textbox", { name: /text/i })).toHaveValue(
    "The powerhouse of the cell is the {{c2::text}}.",
  );

  await notes.getByRole("button", { name: "Card type options" }).click();
  const cardsDialog = page.getByRole("dialog", { name: "Card types for Cloze" });
  await expect(
    cardsDialog.getByText(/Cloze templates render the field named/),
  ).toBeVisible();
  await expect(cardsDialog.getByRole("combobox", { name: "Template" })).toContainText(
    "Cloze",
  );
  await cardsDialog.getByRole("button", { name: "Close card types dialog" }).click();
  await expect(
    preview.getByText("The powerhouse of the cell is the [...].", { exact: false }),
  ).toBeVisible();

  // Anki's stock Cloze answer follows the revealed text with Back Extra.
  await notes.getByRole("textbox", { name: "back_extra" }).fill("ATP is produced here");
  await preview.getByRole("tab", { name: "Back" }).click();
  await expect(
    preview.getByText("ATP is produced here", { exact: false }),
  ).toBeVisible();
});

test("the note type manager adds, renames, and configures a note type", async ({
  page,
}) => {
  const suffix = Date.now();
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");

  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("button", { name: "Manage…" }).click();

  const manager = notes.getByRole("dialog", { name: "Note Types" });
  await expect(manager).toBeVisible();
  await expect(
    manager.getByRole("option", { name: /Basic \(optional reversed card\)/ }),
  ).toBeVisible();

  await manager.getByRole("button", { name: "Add…" }).click();
  const addDialog = notes.getByRole("dialog", { name: "Add Note Type" });
  await addDialog.getByRole("textbox", { name: "Note type name" }).fill(`Custom ${suffix}`);
  await addDialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    manager.getByRole("option", { name: new RegExp(`Custom ${suffix}`) }),
  ).toBeVisible();

  await manager.getByRole("option", { name: new RegExp(`Custom ${suffix}`) }).click();
  await manager.getByRole("button", { name: "Rename…" }).click();
  const renameDialog = notes.getByRole("dialog", { name: "Rename Note Type" });
  await renameDialog.getByRole("textbox", { name: "Note type name" }).fill(`Renamed ${suffix}`);
  await renameDialog.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(
    manager.getByRole("option", { name: new RegExp(`Renamed ${suffix}`) }),
  ).toBeVisible();

  await manager.getByRole("option", { name: new RegExp(`Renamed ${suffix}`) }).click();
  await manager.getByRole("button", { name: "Options…" }).click();
  const options = notes.getByRole("dialog", {
    name: new RegExp(`Options for Renamed ${suffix}`),
  });
  await expect(
    options.getByLabel("Include in quick note type selector"),
  ).toBeVisible();
  await expect(options.getByLabel("LaTeX header")).toHaveValue(/documentclass/);
  await options.getByLabel("LaTeX header").fill("\begin{document}");
  await options.getByRole("button", { name: "Save", exact: true }).click();
  await expect(manager.getByRole("button", { name: "Options…" })).toBeVisible();

  await manager.getByRole("button", { name: /Help for/ }).hover();
  await expect(page.getByTestId("status-hint")).toBeVisible();

  await manager.getByRole("button", { name: "Close", exact: true }).click();
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(picker).toHaveCount(0);
});

test("the preview window caps at 60% and scales a long card to fit", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes
    .getByRole("textbox", { name: /front/i })
    .fill("Long preview question");
  await notes
    .getByRole("textbox", { name: /back/i })
    .fill("Long answer text. ".repeat(120));

  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Preview" });
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "Show answer" }).click();

  const viewport = page.viewportSize()!;
  const box = (await preview.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(viewport.width * 0.6 + 2);
  expect(box.height).toBeLessThanOrEqual(viewport.height * 0.6 + 2);
  const stage = preview.getByTestId("preview-scale-stage");
  await expect
    .poll(async () => Number(await stage.getAttribute("data-scale")))
    .toBeLessThan(0.95);
  // The whole answer remains in the document; it is scaled, not clipped.
  await expect(preview).toContainText("Long answer text.");
  await preview.getByRole("button", { name: "Close", exact: true }).click();
  await expect(preview).toHaveCount(0);
});

test("the editor toolbar previews, collapses fields, and formats text", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const front = notes.getByRole("textbox", { name: /front/i });
  const back = notes.getByRole("textbox", { name: /back/i });

  await front.fill("toolbar question");
  await back.fill("toolbar answer");

  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Preview" });
  await expect(preview).toBeVisible();
  const previewBox = (await preview.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(previewBox.width).toBeLessThanOrEqual(viewport.width * 0.6 + 2);
  expect(previewBox.height).toBeLessThanOrEqual(viewport.height * 0.6 + 2);
  await expect(preview.getByTestId("preview-scale-stage")).toHaveAttribute(
    "data-scale",
    "1",
  );
  // The window reproduces the review card's kicker and bottom bar.
  await expect(preview.getByText(/Basic · Forward/i)).toBeVisible();
  await expect(preview.getByText("toolbar question")).toBeVisible();
  await expect(preview.getByText("toolbar answer")).toHaveCount(0);
  await preview.getByRole("button", { name: "Show answer" }).click();
  await expect(preview.getByText("toolbar answer")).toBeVisible();
  for (const label of ["Again", "Hard", "Good", "Easy"]) {
    await expect(preview.getByRole("button", { name: label })).toBeVisible();
  }
  await preview.getByRole("button", { name: "Close", exact: true }).click();
  await expect(preview).toHaveCount(0);

  await expect(notes.getByRole("button", { name: "Bold" })).toBeEnabled();
  await expect(notes.getByRole("button", { name: "Insert image" })).toBeEnabled();
  await front.click();
  await front.press("Control+a");
  await notes.getByRole("button", { name: "Bold" }).click();
  await expect(front).toHaveValue("**toolbar question**");
  await notes.getByRole("button", { name: "Bulleted list" }).click();
  await expect(front).toHaveValue("- **toolbar question**");
  await notes.getByRole("button", { name: "Trademark" }).click();
  await expect(front).toHaveValue(/™/);

  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const formattedPreview = page.getByRole("dialog", { name: "Preview" });
  await expect(formattedPreview.locator("strong")).toHaveText("toolbar question");
  await formattedPreview.getByRole("button", { name: "Close", exact: true }).click();

  await notes.getByRole("button", { name: "Toggle front field" }).click();
  await expect(notes.getByRole("textbox", { name: /front/i })).toHaveCount(0);
  await notes.getByRole("button", { name: "Toggle front field" }).click();
  await expect(notes.getByRole("textbox", { name: /front/i })).toBeVisible();
});

test("the editor undoes and redoes field edits", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const front = notes.getByRole("textbox", { name: /front/i });
  const undo = notes.getByRole("button", { name: "Undo field edit" });
  const redo = notes.getByRole("button", { name: "Redo field edit" });

  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();

  await front.fill("abc");
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(front).toHaveValue("");
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(front).toHaveValue("abc");

  // The keyboard shortcuts use the same stack as the toolbar buttons.
  await front.click();
  await page.keyboard.press("Control+z");
  await expect(front).toHaveValue("");
  await page.keyboard.press("Control+Shift+z");
  await expect(front).toHaveValue("abc");

  // A toolbar action is one discrete step after a typing run.
  await front.press("Control+a");
  await notes.getByRole("button", { name: "Bold" }).click();
  await expect(front).toHaveValue("**abc**");
  await undo.click();
  await expect(front).toHaveValue("abc");
  await undo.click();
  await expect(front).toHaveValue("");
});

test("inline formatting keeps a double-click's trailing space", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill("alpha beta gamma");
  await front.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement;
    textarea.focus();
    // A double-click selects the word plus the following space.
    textarea.setSelectionRange(6, 11);
  });

  await notes.getByRole("button", { name: "Bold" }).click();
  await expect(front).toHaveValue("alpha **beta** gamma");
});

test("the pane toggle keeps the right corner and the control level", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const toggle = notes.getByRole("button", { name: "Toggle preview pane" });
  const typeButton = notes.getByRole("button", { name: "Note type" });

  // Narrow widths wrap Note type, Card type, and Deck; the toggle stays put.
  for (const width of [1100, 560]) {
    await page.setViewportSize({ width, height: 720 });
    await expect
      .poll(async () => {
        const toggleBox = await toggle.boundingBox();
        const typeBox = await typeButton.boundingBox();
        return toggleBox && typeBox
          ? Math.abs(toggleBox.y - typeBox.y)
          : Number.POSITIVE_INFINITY;
      })
      .toBeLessThan(1.5);
    await expect
      .poll(async () => {
        const toggleBox = await toggle.boundingBox();
        const panelBox = await notes.boundingBox();
        return toggleBox && panelBox
          ? panelBox.x + panelBox.width - (toggleBox.x + toggleBox.width)
          : Number.NEGATIVE_INFINITY;
      })
      .toBeGreaterThan(8);
    const toggleBox = await toggle.boundingBox();
    const panelBox = await notes.boundingBox();
    const inset =
      panelBox!.x + panelBox!.width - (toggleBox!.x + toggleBox!.width);
    expect(inset).toBeLessThan(30);
  }
  await page.setViewportSize({ width: 1280, height: 720 });

  // The bar spans the whole work area and survives collapsing the preview.
  const bar = notes.locator("header").first();
  await expect
    .poll(async () => {
      const barBox = await bar.boundingBox();
      const panelBox = await notes.boundingBox();
      return barBox && panelBox
        ? Math.abs(barBox.x - panelBox.x) + Math.abs(barBox.width - panelBox.width)
        : Number.POSITIVE_INFINITY;
    })
    .toBeLessThan(4);
  await toggle.click();
  await expect(toggle).toBeVisible();
  await expect(typeButton).toBeVisible();
});

test("the preview tabs default to the front and keep the chosen face", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill("tab front");
  await notes.getByRole("textbox", { name: /back/i }).fill("tab back");

  const frontTab = preview.getByRole("tab", { name: "Front" });
  const backTab = preview.getByRole("tab", { name: "Back" });
  await expect(frontTab).toHaveAttribute("aria-selected", "true");
  await expect(preview.getByText("tab front")).toBeVisible();
  await expect(preview.getByText("tab back")).toHaveCount(0);

  await backTab.click();
  await expect(backTab).toHaveAttribute("aria-selected", "true");
  await expect(preview.getByText("tab back")).toBeVisible();

  // Editing and saving keep the chosen face.
  await notes.getByRole("textbox", { name: /front/i }).fill("tab front edited");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(backTab).toHaveAttribute("aria-selected", "true");

  // Opening another card starts on the front again.
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await expect(frontTab).toHaveAttribute("aria-selected", "true");
  // The old Front/Back divider is gone.
  await expect(
    preview.getByRole("separator", { name: "Resize front and back preview" }),
  ).toHaveCount(0);
});

test("fields grow with content and tags stay above the actions", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const front = notes.getByRole("textbox", { name: /front/i });
  const back = notes.getByRole("textbox", { name: /back/i });

  const frontBefore = await front.boundingBox();
  const backBefore = await back.boundingBox();
  expect(Math.abs(frontBefore!.height - backBefore!.height)).toBeLessThan(2);

  await front.fill("line one\nline two\nline three\nline four");
  const frontAfter = await front.boundingBox();
  expect(frontAfter!.height).toBeGreaterThan(frontBefore!.height + 20);

  await front.hover();
  await notes.getByRole("button", { name: "Clear front field" }).click();
  await expect(front).toHaveValue("");
  const cleared = await front.boundingBox();
  expect(cleared!.height).toBeLessThan(frontAfter!.height);

  const tags = notes.getByRole("textbox", { name: "Tags" });
  await expect(tags).toBeVisible();
  const tagsBox = await tags.boundingBox();
  const saveBox = await notes.getByRole("button", { name: "Save" }).boundingBox();
  expect(tagsBox!.y).toBeLessThan(saveBox!.y);
  expect(tagsBox!.y + tagsBox!.height).toBeLessThanOrEqual(saveBox!.y + 1);
});

test("saving without a deck explains what is missing", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("button", { name: "New", exact: true }).first().click();
  await notes.getByRole("textbox", { name: /front/i }).fill("Needs a deck");

  const save = notes.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(notes.getByText("Choose a deck before saving.")).toBeVisible();
  await expect(
    notes.getByRole("dialog", { name: "Close without saving" }),
  ).toHaveCount(0);
});
