import { writeFileSync } from "node:fs";

import { expect, test, type Locator } from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  expectFieldValue,
  pasteHtml,
  pasteText,
  selectFieldRange,
} from "./support/fields";
import { createDeck } from "./support/sessions";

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
  // The stock Basic back repeats the question through {{FrontSide}}.
  await expect(preview.getByText(front)).toBeVisible();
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

  const properties = notes.getByRole("button", { name: "Card properties" });
  // The menu is portaled so a pane cannot clip it.
  const propertiesMenu = page.getByRole("menu", { name: "Card properties" });
  // With no note tier, the first Down lands on the resolved default (c).
  await properties.click();
  await expect(properties).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    propertiesMenu.getByRole("menuitemradio", { name: /Testable/ }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(properties).toBeFocused();

  await properties.click();
  await propertiesMenu.getByRole("menuitemradio", { name: /Vital/ }).click();
  await expect(notes.getByTestId("note-action-status")).toContainText(
    "Importance: Vital (9.0)",
  );
  const statusBox = await notes.getByTestId("note-action-status").boundingBox();
  const menuBox = await properties.boundingBox();
  // The status text sits on the same line as the retention control it describes;
  // the remaining buttons may wrap below at narrow editor widths.
  const statusCenter = statusBox!.y + statusBox!.height / 2;
  const menuCenter = menuBox!.y + menuBox!.height / 2;
  expect(Math.abs(statusCenter - menuCenter)).toBeLessThan(1.5);

  await properties.click();
  await propertiesMenu.getByRole("menuitemradio", { name: "85%", exact: true }).click();
  await expect(notes.getByTestId("note-action-status")).toContainText(
    "Retention: 85%",
  );

  // The menu opens with no item focused. The first Down selects the current
  // importance tier, the first Up selects Deck; after that, Up/Down move
  // between sections and wrap while Left/Right stay inside the row.
  await properties.click();
  await expect(properties).toBeFocused();
  const importanceVital = propertiesMenu.getByRole("menuitemradio", {
    name: /Vital/,
  });
  const retention80 = propertiesMenu.getByRole("menuitemradio", {
    name: "80%",
    exact: true,
  });
  const retention85 = propertiesMenu.getByRole("menuitemradio", {
    name: "85%",
    exact: true,
  });
  const deckItem = propertiesMenu.getByRole("menuitem", { name: /^Deck/ });
  await page.keyboard.press("ArrowDown");
  await expect(importanceVital).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(retention85).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(retention80).toBeFocused();
  // Left clamps at the row's first item instead of wrapping into a section.
  await page.keyboard.press("ArrowLeft");
  await expect(retention80).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(retention85).toBeFocused();
  await page.keyboard.press("Home");
  await expect(importanceVital).toBeFocused();
  // Up from the first section wraps to the last one.
  await page.keyboard.press("ArrowUp");
  await expect(deckItem).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(importanceVital).toBeFocused();
  await page.keyboard.press("End");
  await expect(deckItem).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(propertiesMenu).toHaveCount(0);
  await expect(properties).toBeFocused();

  // The first Up from the trigger selects Deck directly.
  await properties.click();
  await expect(properties).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(deckItem).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(properties).toBeFocused();

  // Enter chooses the focused option, like a click.
  await properties.click();
  await expect(properties).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(importanceVital).toBeFocused();
  await page.keyboard.press("ArrowRight");
  const importanceHighYield = propertiesMenu.getByRole("menuitemradio", {
    name: /High-Yield/,
  });
  await expect(importanceHighYield).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(propertiesMenu).toHaveCount(0);
  await expect(notes.getByTestId("note-action-status")).toContainText(
    "Importance: High-Yield (5.0)",
  );

  // Every picker opened here returns to its row when it closes, whether a
  // value was chosen or the picker was simply cancelled.
  await properties.click();
  const noteTypeItem = propertiesMenu.getByRole("menuitem", {
    name: /^Note type/,
  });
  await noteTypeItem.click();
  const typePicker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await expect(typePicker).toBeVisible();
  await typePicker.getByRole("button", { name: "Cancel" }).click();
  await expect(typePicker).toHaveCount(0);
  await expect(propertiesMenu).toBeVisible();
  await expect(noteTypeItem).toBeFocused();

  await noteTypeItem.click();
  await expect(typePicker).toBeVisible();
  await typePicker.getByRole("option", { selected: true }).click();
  await typePicker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(typePicker).toHaveCount(0);
  await expect(propertiesMenu).toBeVisible();
  await expect(noteTypeItem).toBeFocused();

  await deckItem.click();
  const deckPicker = notes.getByRole("dialog", { name: "Choose deck" });
  await expect(deckPicker).toBeVisible();
  await expect(deckPicker.getByLabel("Filter decks")).toBeFocused();
  await deckPicker.getByRole("option", { name: /\(current deck\)/ }).click();
  await deckPicker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(deckPicker).toHaveCount(0);
  await expect(propertiesMenu).toBeVisible();
  await expect(deckItem).toBeFocused();

  const cardTypeItem = propertiesMenu.getByRole("menuitem", {
    name: /^Card type/,
  });
  await cardTypeItem.click();
  const cardTypeDialog = notes.getByRole("dialog", { name: "Card type" });
  await expect(cardTypeDialog).toBeVisible();
  await expect(
    cardTypeDialog.getByRole("radio", { name: "Forward" }),
  ).toBeChecked();
  await cardTypeDialog
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(cardTypeDialog).toHaveCount(0);
  await expect(propertiesMenu).toBeVisible();
  await expect(cardTypeItem).toBeFocused();

  await cardTypeItem.click();
  await cardTypeDialog.getByRole("button", { name: "Edit templates…" }).click();
  const templatesDialog = page.getByRole("dialog", {
    name: "Card types for Basic",
  });
  await expect(templatesDialog).toBeVisible();
  await templatesDialog
    .getByRole("button", { name: "Close card types dialog" })
    .click();
  await expect(templatesDialog).toHaveCount(0);
  await expect(propertiesMenu).toBeVisible();
  await expect(cardTypeItem).toBeFocused();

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
    "{{FrontSide}}\n\n<hr id=answer>\n\n{{back}}\n\n{{source}}",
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
  await expectFieldValue(
    notes.getByRole("textbox", { name: /front/i }),
    front,
  );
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
  await selectFieldRange(text, 34, 34);
  await notes.getByLabel("Cloze number").selectOption("2");
  await notes.getByRole("button", { name: "Cloze", exact: true }).click();
  await expectFieldValue(
    notes.getByRole("textbox", { name: /text/i }),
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
    manager.getByRole("option", {
      name: /^Basic \(optional reversed card\)(?! \(restored\))/,
    }),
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

test("the preview window opens at 80% and scrolls a real-size long card", async ({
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
  const preview = page.getByTestId("preview-window");
  await expect(preview).toBeVisible();

  const viewport = page.viewportSize()!;
  const box = (await preview.boundingBox())!;
  expect(Math.abs(box.width - viewport.width * 0.8)).toBeLessThanOrEqual(2);
  expect(Math.abs(box.height - viewport.height * 0.8)).toBeLessThanOrEqual(2);

  // No scaling stage: the front and back share the real review face styling.
  await expect(preview.getByTestId("preview-scale-stage")).toHaveCount(0);
  const questionText = preview.getByText("Long preview question").first();
  const questionStyle = await questionText.evaluate((element) => ({
    size: getComputedStyle(element).fontSize,
    align: getComputedStyle(element).textAlign,
  }));
  await preview.getByRole("button", { name: "Show answer" }).click();
  await expect(preview).toContainText("Long answer text.");
  const answerText = preview.getByText(/Long answer text\./).first();
  const answerStyle = await answerText.evaluate((element) => ({
    size: getComputedStyle(element).fontSize,
    align: getComputedStyle(element).textAlign,
  }));
  expect(answerStyle).toEqual(questionStyle);
  expect(answerStyle.align).toBe("left");
  await expect
    .poll(async () =>
      preview.locator("article").first().evaluate((element) =>
        getComputedStyle(element).transform,
      ),
    )
    .toBe("none");

  const scroll = preview.getByTestId("preview-scroll");
  const metrics = await scroll.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

  const footer = preview.getByTestId("preview-review-footer");
  const closeRow = preview.getByTestId("preview-close-row");
  const footerBefore = (await footer.boundingBox())!;
  const closeBefore = (await closeRow.boundingBox())!;
  await scroll.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const footerAfter = (await footer.boundingBox())!;
  const closeAfter = (await closeRow.boundingBox())!;
  expect(Math.abs(footerAfter.y - footerBefore.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(closeAfter.y - closeBefore.y)).toBeLessThanOrEqual(1);

  // The fixed review bar still works while the card face is scrolled.
  await preview.getByRole("button", { name: "Again" }).click();
  await expect(preview.getByRole("button", { name: "Show answer" })).toBeVisible();

  await preview.getByRole("button", { name: "Close", exact: true }).click();
  await expect(preview).toHaveCount(0);
  // Focus returns to the Preview trigger.
  await expect(
    notes.getByRole("button", { name: "Preview", exact: true }),
  ).toBeFocused();
});

test("Tab moves between field text and skips field header controls", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const front = notes.getByRole("textbox", { name: /front/i });
  const back = notes.getByRole("textbox", { name: /back/i });

  // A new note opens with the caret already in its first field.
  await expect(front).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(back).toBeFocused();
  await page.keyboard.type("answer typed after tab");
  await expectFieldValue(back, "answer typed after tab");

  await page.keyboard.press("Shift+Tab");
  await expect(front).toBeFocused();

  // A collapsed field is still reachable: its label becomes the Tab stop.
  const backToggle = notes.getByRole("button", { name: "Toggle Back field" });
  await backToggle.click();
  await front.click();
  await page.keyboard.press("Tab");
  await expect(backToggle).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(back).toBeFocused();
});

test("opening a saved note puts the caret at the end of the first field", async ({
  page,
  request,
}) => {
  const deckId = await createDeck(request, `Editor focus ${Date.now()}`);
  const stamp = `EditorFocus${Date.now()}`;
  const created = await request.post(`/v1/notes`, {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: { front: `${stamp} front`, back: `${stamp} back` },
    },
  });
  expect(created.ok()).toBeTruthy();
  const note = (await created.json()) as {
    cards: Array<{ card_id: string }>;
  };

  await page.goto("/");
  await openActivityPanel(page, "Browse", "Browse");
  const browse = page.getByTestId("browse-panel");
  await browse.getByLabel("Search cards").fill(`front:${stamp}`);
  await browse.getByLabel("Search cards").press("Enter");
  const row = browse.locator(`tr[data-card-id="${note.cards[0]!.card_id}"]`);
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  await page.getByText("Edit in Notes panel", { exact: true }).click();

  const notes = page.getByTestId("notes-panel");
  const front = notes.getByRole("textbox", { name: /front/i });
  const back = notes.getByRole("textbox", { name: /back/i });
  await expect(front).toBeFocused();
  await page.keyboard.type("!");
  await expectFieldValue(front, `${stamp} front!`);

  // Back has never been focused: Tab puts the caret at its end.
  await page.keyboard.press("Tab");
  await expect(back).toBeFocused();
  await page.keyboard.type("!");
  await expectFieldValue(back, `${stamp} back!`);

  // Returning to Front restores the caret left there, also at the end.
  await page.keyboard.press("Shift+Tab");
  await expect(front).toBeFocused();
  await page.keyboard.type("?");
  await expectFieldValue(front, `${stamp} front!?`);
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
  expect(Math.abs(previewBox.width - viewport.width * 0.8)).toBeLessThanOrEqual(
    2,
  );
  expect(
    Math.abs(previewBox.height - viewport.height * 0.8),
  ).toBeLessThanOrEqual(2);
  await expect(preview.getByTestId("preview-scale-stage")).toHaveCount(0);
  // The window reproduces the review card's kicker and bottom bar.
  await expect(preview.getByText(/Basic · Forward/i)).toBeVisible();
  await expect(preview.getByText("toolbar question")).toBeVisible();
  await expect(preview.getByText("toolbar answer")).toHaveCount(0);
  await preview.getByRole("button", { name: "Show answer" }).click();
  await expect(preview.getByText("toolbar answer")).toBeVisible();
  await expect(preview.getByText("toolbar question")).toBeVisible();
  for (const label of ["Again", "Hard", "Good", "Easy"]) {
    await expect(preview.getByRole("button", { name: label })).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);

  await expect(notes.getByRole("button", { name: "Bold" })).toBeEnabled();
  await expect(
    notes.getByRole("button", { name: "Superscript", exact: true }),
  ).toBeEnabled();
  await expect(
    notes.getByRole("button", { name: "Subscript", exact: true }),
  ).toBeEnabled();
  await expect(notes.getByRole("button", { name: "Insert media" })).toBeEnabled();
  await notes.getByRole("button", { name: "Insert media" }).click();
  const mediaMenu = page.getByTestId("editor-media-menu");
  await expect(mediaMenu).toBeVisible();
  await expect(page.getByTestId("editor-insert-from-library")).toBeVisible();
  await expect(page.getByTestId("editor-upload-media")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(mediaMenu).toHaveCount(0);
  await front.click();
  await front.press("Control+a");
  await notes.getByRole("button", { name: "Bold" }).click();
  await expectFieldValue(front, "**toolbar question**");
  await notes.getByRole("button", { name: "Bulleted list" }).click();
  await expectFieldValue(front, "- **toolbar question**");
  await notes.getByRole("button", { name: "Trademark" }).click();
  await expectFieldValue(front, /™/);

  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const formattedPreview = page.getByRole("dialog", { name: "Preview" });
  await expect(formattedPreview.locator("strong")).toHaveText("toolbar question");
  await formattedPreview.getByRole("button", { name: "Close", exact: true }).click();

  await notes.getByRole("button", { name: "Toggle front field" }).click();
  await expect(notes.getByRole("textbox", { name: /front/i })).toHaveCount(0);
  await notes.getByRole("button", { name: "Toggle front field" }).click();
  await expect(notes.getByRole("textbox", { name: /front/i })).toBeVisible();
});

test("the preview window moves, resizes, remembers geometry, and stays within 80%", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("textbox", { name: /front/i }).fill("Geometry card");
  await notes.getByRole("textbox", { name: /back/i }).fill("Geometry answer");
  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByTestId("preview-window");
  await expect(preview).toBeVisible();
  const viewport = page.viewportSize()!;

  const header = preview.locator("header");
  const headerBox = (await header.boundingBox())!;
  const before = (await preview.boundingBox())!;
  await page.mouse.move(
    headerBox.x + headerBox.width / 2,
    headerBox.y + headerBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    headerBox.x + headerBox.width / 2 + 80,
    headerBox.y + headerBox.height / 2 + 40,
  );
  await page.mouse.up();
  const moved = (await preview.boundingBox())!;
  expect(Math.abs(moved.x - before.x)).toBeGreaterThan(20);
  expect(Math.abs(moved.y - before.y)).toBeGreaterThan(20);

  const resize = preview.getByRole("separator", {
    name: "Resize preview window",
  });
  const resizeBox = (await resize.boundingBox())!;
  await page.mouse.move(resizeBox.x + 4, resizeBox.y + 4);
  await page.mouse.down();
  await page.mouse.move(viewport.width - 1, viewport.height - 1);
  await page.mouse.up();
  const clamped = (await preview.boundingBox())!;
  expect(clamped.width).toBeLessThanOrEqual(viewport.width * 0.8 + 2);
  expect(clamped.height).toBeLessThanOrEqual(viewport.height * 0.8 + 2);
  expect(clamped.x).toBeGreaterThanOrEqual(0);
  expect(clamped.y).toBeGreaterThanOrEqual(0);
  expect(clamped.x + clamped.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(clamped.y + clamped.height).toBeLessThanOrEqual(viewport.height + 1);

  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const reopened = page.getByTestId("preview-window");
  await expect(reopened).toBeVisible();
  const restored = (await reopened.boundingBox())!;
  expect(Math.abs(restored.x - clamped.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(restored.y - clamped.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(restored.width - clamped.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(restored.height - clamped.height)).toBeLessThanOrEqual(2);
  const stored = await page.evaluate(() =>
    Object.keys(localStorage).some((key) =>
      key.includes("preview-window.geometry"),
    ),
  );
  expect(stored).toBe(true);

  await page.setViewportSize({ width: 1000, height: 700 });
  await expect
    .poll(async () => (await reopened.boundingBox())!.width)
    .toBeLessThanOrEqual(1000 * 0.8 + 2);
  const shrunk = (await reopened.boundingBox())!;
  expect(shrunk.height).toBeLessThanOrEqual(700 * 0.8 + 2);
  await page.setViewportSize({ width: 1280, height: 720 });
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
  await expectFieldValue(front, "");
  await expect(redo).toBeEnabled();
  await redo.click();
  await expectFieldValue(front, "abc");

  // The keyboard shortcuts use the same stack as the toolbar buttons.
  await front.click();
  await page.keyboard.press("Control+z");
  await expectFieldValue(front, "");
  await page.keyboard.press("Control+Shift+z");
  await expectFieldValue(front, "abc");

  // A toolbar action is one discrete step after a typing run.
  await front.press("Control+a");
  await notes.getByRole("button", { name: "Bold" }).click();
  await expectFieldValue(front, "**abc**");
  await undo.click();
  await expectFieldValue(front, "abc");
  await undo.click();
  await expectFieldValue(front, "");
});

test("inline formatting keeps a double-click's trailing space", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill("alpha beta gamma");
  // A double-click selects the word plus the following space.
  await selectFieldRange(front, 6, 11);

  await notes.getByRole("button", { name: "Bold" }).click();
  await expectFieldValue(front, "alpha **beta** gamma");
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
  await expect(preview.getByText("tab front")).toBeVisible();

  // Editing and saving keep the chosen face.
  await notes.getByRole("textbox", { name: /front/i }).fill("tab front edited");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(backTab).toHaveAttribute("aria-selected", "true");
  await expect(preview.getByText("tab front edited")).toBeVisible();

  // Opening another card starts on the front again.
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await expect(frontTab).toHaveAttribute("aria-selected", "true");
  // The old Front/Back divider is gone.
  await expect(
    preview.getByRole("separator", { name: "Resize front and back preview" }),
  ).toHaveCount(0);
});

test("the editor back tab and preview follow the note type's back template", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const typeName = `Editor back type ${suffix}`;
  const cloned = await request.post("/v1/note-types", {
    data: { name: typeName, clone_from: "basic" },
  });
  expect(cloned.ok()).toBeTruthy();
  const type = (await cloned.json()) as {
    note_type_id: string;
    key: string;
    templates: Array<{ key: string; name: string }>;
  };
  const saved = await request.put(
    `/v1/note-types/${type.note_type_id}/templates`,
    {
      data: {
        templates: [
          {
            name: type.templates[0]!.name,
            original_key: type.templates[0]!.key,
            question: "{{front}}",
            answer: "{{FrontSide}}<br>{{back}}",
          },
        ],
      },
    },
  );
  expect(saved.ok()).toBeTruthy();

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: typeName }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();

  const frontText = `Editor front ${suffix}`;
  const backText = `Editor back ${suffix}`;
  await notes.getByRole("textbox", { name: /front/i }).fill(frontText);
  await notes.getByRole("textbox", { name: /back/i }).fill(backText);

  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await preview.getByRole("tab", { name: "Back" }).click();
  await expect(preview.getByText(frontText)).toBeVisible();
  await expect(preview.getByText(backText)).toBeVisible();

  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const window = page.getByRole("dialog", { name: "Preview" });
  await expect(window.getByText(frontText)).toBeVisible();
  await window.getByRole("button", { name: "Show answer" }).click();
  await expect(window.getByText(frontText)).toBeVisible();
  await expect(window.getByText(backText)).toBeVisible();
});

test("fields grow with content and tags stay above the actions", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const front = notes.getByRole("textbox", { name: /front/i });
  const back = notes.getByRole("textbox", { name: /back/i });
  await expect(front).toBeVisible();
  await expect(back).toBeVisible();

  const frontBefore = await front.boundingBox();
  const backBefore = await back.boundingBox();
  expect(frontBefore).not.toBeNull();
  expect(backBefore).not.toBeNull();
  expect(Math.abs(frontBefore!.height - backBefore!.height)).toBeLessThan(2);

  await front.fill("line one\nline two\nline three\nline four");
  const frontAfter = await front.boundingBox();
  expect(frontAfter).not.toBeNull();
  expect(frontAfter!.height).toBeGreaterThan(frontBefore!.height + 20);

  await front.hover();
  await notes.getByRole("button", { name: "Clear front field" }).click();
  await expectFieldValue(front, "");
  const cleared = await front.boundingBox();
  expect(cleared).not.toBeNull();
  expect(cleared!.height).toBeLessThan(frontAfter!.height);

  const tags = notes.getByRole("textbox", { name: "Tags" });
  await expect(tags).toBeVisible();
  const tagsBox = await tags.boundingBox();
  const saveBox = await notes.getByRole("button", { name: "Save" }).boundingBox();
  expect(tagsBox).not.toBeNull();
  expect(saveBox).not.toBeNull();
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

test("the unsaved-changes dialog moves between actions with Left and Right", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("textbox", { name: /front/i }).fill("arrow prompt");
  await notes.getByRole("button", { name: "Close", exact: true }).click();
  const warning = page.getByRole("dialog", { name: "Close without saving" });
  await expect(warning).toBeVisible();
  const discard = warning.getByRole("button", { name: "Discard and close" });
  const keep = warning.getByRole("button", { name: "Keep editing" });
  await expect(keep).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(discard).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(keep).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(warning).toHaveCount(0);
  await expect(page.getByTestId("welcome-panel")).toBeVisible();
});

test("the field caret is thick and text-coloured, and the drawn selection uses the theme token", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill("caret probe");
  await selectFieldRange(front, 6, 11);

  const measured = () =>
    front.evaluate((element) => {
      const editor = element.closest(".cm-editor");
      const cursor = editor?.querySelector(".cm-cursor");
      const selection = editor?.querySelector(".cm-selectionBackground");
      const probe = document.createElement("span");
      probe.style.background = "var(--accent-soft)";
      element.appendChild(probe);
      const expectedSelection = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        width: cursor ? getComputedStyle(cursor).borderLeftWidth : "",
        cursorColor: cursor ? getComputedStyle(cursor).borderLeftColor : "",
        textColor: getComputedStyle(element).color,
        selectionColor: selection
          ? getComputedStyle(selection).backgroundColor
          : "",
        expectedSelection,
      };
    });

  // CodeMirror paints its cursor layer on the next measure, not synchronously.
  await expect.poll(async () => (await measured()).width).toBe("2px");

  // The caret and selection follow the palette on every family of theme.
  for (const theme of [
    "dark",
    "dracula",
    "tokyo-night",
    "nord",
    "light",
    "solarized-light",
    "catppuccin-latte",
  ]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const result = await measured();
    expect(result.width, theme).toBe("2px");
    expect(result.cursorColor, theme).toBe(result.textColor);
    expect(result.selectionColor, theme).toBe(result.expectedSelection);
  }

  // A plain input uses the same caret colour; only its width stays native.
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  const tagsColors = await notes
    .getByRole("textbox", { name: "Tags" })
    .evaluate((element) => ({
      caret: getComputedStyle(element).caretColor,
      text: getComputedStyle(element).color,
    }));
  expect(tagsColors.caret).toBe(tagsColors.text);
});

test("the notes editor keeps pasted HTML formatting and normalizes inline math", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await notes.getByRole("button", { name: "New", exact: true }).click();

  const front = notes.getByRole("textbox", { name: /front/i });
  const back = notes.getByRole("textbox", { name: /back/i });
  await pasteHtml(
    front,
    '<p><strong>Pasted</strong> and <a href="https://example.com/a">link</a></p>',
    "Pasted and link",
  );
  await expectFieldValue(
    front,
    "**Pasted** and [link](<https://example.com/a>)",
  );

  await pasteText(back, "Energy is $E = mc^2$.");
  await expectFieldValue(back, "Energy is \\(E = mc^2\\).");
});
