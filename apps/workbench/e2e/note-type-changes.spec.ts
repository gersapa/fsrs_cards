import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "./fixtures/test";

import { expectFieldValue } from "./support/fields";

async function createCustomBasicType(
  request: APIRequestContext,
  label: string,
): Promise<string> {
  const name = `${label} ${Date.now()}`;
  const created = await request.post("/v1/note-types", {
    data: { name, clone_from: "basic" },
  });
  expect(created.ok()).toBeTruthy();
  const type = (await created.json()) as {
    note_type_id: string;
    templates: Array<{ key: string; name: string }>;
  };
  // Keep this type's preview independent of the stock Basic back template.
  const saved = await request.put(
    `/v1/note-types/${type.note_type_id}/templates`,
    {
      data: {
        templates: [
          {
            name: type.templates[0]!.name,
            original_key: type.templates[0]!.key,
            question: "{{front}}",
            answer: "{{back}}",
          },
        ],
      },
    },
  );
  expect(saved.ok()).toBeTruthy();
  return name;
}

async function chooseNoteType(page: Page, name: string): Promise<void> {
  const notes = page.getByTestId("notes-panel");
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await picker.getByRole("option", { name: new RegExp(`^${escaped}`) }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
}

test("changing the note type on a saved note maps fields and rebuilds cards", async ({
  page,
  request,
}) => {
  const noteType = await createCustomBasicType(request, "Type change");
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await chooseNoteType(page, noteType);
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill("change me");
  await notes.getByRole("textbox", { name: /back/i }).fill("changed");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();

  const typeButton = notes.getByRole("button", { name: "Note type" });
  await expect(typeButton).toBeEnabled();
  await typeButton.click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: /^Basic \+ Reversed/ }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(typeButton).toContainText("Basic + Reversed");
  await expectFieldValue(
    notes.getByRole("textbox", { name: /front/i }),
    "change me",
  );
  await expect(
    notes.getByRole("combobox", { name: "Card type" }).getByRole("option"),
  ).toHaveCount(2);
});

test("changing to a type with a different field count warns first", async ({
  page,
  request,
}) => {
  const noteType = await createCustomBasicType(request, "Field count");
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await chooseNoteType(page, noteType);
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill("warn front");
  await notes.getByRole("textbox", { name: /back/i }).fill("warn back");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();

  const typeButton = notes.getByRole("button", { name: "Note type" });
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await typeButton.click();
  await picker
    .getByRole("option", {
      name: /^Basic \(optional reversed card\)(?! \(restored\))/,
    })
    .click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();

  const warning = notes.getByRole("alertdialog", { name: "Change note type" });
  await expect(warning).toBeVisible();
  // Stock types now carry the source field after back: the custom Basic copy
  // has three fields and the optional-reversed target has four.
  await expect(warning.getByText(/\(3 fields\)/)).toBeVisible();
  await expect(warning.getByText(/\(4 fields\)/)).toBeVisible();
  await warning.getByRole("button", { name: "Cancel" }).click();
  await expect(warning).toHaveCount(0);
  await expect(typeButton).toContainText(noteType);

  // The same warning opened from Card properties returns to its Note type row.
  const properties = notes.getByRole("button", { name: "Card properties" });
  const propertiesMenu = notes.getByRole("menu", { name: "Card properties" });
  await properties.click();
  await propertiesMenu.getByRole("menuitem", { name: /^Note type/ }).click();
  await picker
    .getByRole("option", {
      name: /^Basic \(optional reversed card\)(?! \(restored\))/,
    })
    .click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Cancel" }).click();
  await expect(warning).toHaveCount(0);
  await expect(propertiesMenu).toBeVisible();
  await expect(
    propertiesMenu.getByRole("menuitem", { name: /^Note type/ }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(propertiesMenu).toHaveCount(0);

  await typeButton.click();
  await picker
    .getByRole("option", {
      name: /^Basic \(optional reversed card\)(?! \(restored\))/,
    })
    .click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await warning.getByRole("button", { name: "Change note type" }).click();
  await expect(typeButton).toContainText("Basic (optional reversed card)");
  await expect(notes.getByRole("textbox", { name: /add_reverse/i })).toBeVisible();
});

test("the card types window adds, edits, and removes a card type", async ({
  page,
  request,
}) => {
  const noteType = await createCustomBasicType(request, "Card types");
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await chooseNoteType(page, noteType);
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill("card front");
  await notes.getByRole("textbox", { name: /back/i }).fill("card back");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();

  await notes.getByRole("button", { name: "Card type options" }).click();
  const dialog = page.getByRole("dialog", { name: `Card types for ${noteType}` });
  await dialog.getByRole("button", { name: "Card type options" }).click();
  await dialog.getByRole("menuitem", { name: "Add Card Type…" }).click();
  await dialog.getByLabel("New card type name").fill("Reverse");
  await dialog.getByRole("button", { name: "Add card type" }).click();
  await dialog
    .getByRole("combobox", { name: "Template" })
    .selectOption({ label: "2: Reverse" });
  await dialog.getByRole("textbox", { name: "Front template" }).fill("{{back}}");
  await dialog
    .getByRole("tablist", { name: "Template editor" })
    .getByRole("tab", { name: "Back" })
    .click();
  await dialog.getByRole("textbox", { name: "Back template" }).fill("{{front}}");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const cardTypeSelect = notes.getByRole("combobox", { name: "Card type" });
  await expect(cardTypeSelect.getByRole("option")).toHaveCount(2);
  await cardTypeSelect.selectOption({ label: "Reverse" });
  await expect(preview.getByText("card back")).toBeVisible();

  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const previewWindow = page.getByRole("dialog", { name: "Preview" });
  await expect(previewWindow.getByRole("button", { name: "Card 2" })).toBeVisible();
  await previewWindow.getByRole("button", { name: "Card 2" }).click();
  await expect(previewWindow.getByText("card back")).toBeVisible();
  await previewWindow.getByRole("button", { name: "Show answer" }).click();
  await expect(previewWindow.getByText("card front")).toBeVisible();
  await previewWindow.getByRole("button", { name: "Close", exact: true }).click();

  await notes.getByRole("button", { name: "Card type options" }).click();
  await dialog.getByRole("combobox", { name: "Template" }).selectOption({
    label: "2: Reverse",
  });
  await dialog.getByRole("button", { name: "Card type options" }).click();
  await dialog.getByRole("menuitem", { name: "Remove Card Type…" }).click();
  await dialog.getByRole("button", { name: "Remove card type" }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cardTypeSelect.getByRole("option")).toHaveCount(1);
});

test("the card types window splits, swaps panes, and previews options", async ({
  page,
  request,
}) => {
  const noteType = await createCustomBasicType(request, "Card types window");
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await chooseNoteType(page, noteType);
  await notes.getByRole("button", { name: "Card type options" }).click();
  const dialog = page.getByRole("dialog", { name: `Card types for ${noteType}` });
  await expect(dialog).toBeVisible();

  // The window floats and can be resized from its bottom-right corner.
  expect(await dialog.evaluate((element) => getComputedStyle(element).resize)).toBe(
    "both",
  );

  const templatePane = dialog.getByRole("region", { name: "Template" });
  const previewPane = dialog.getByRole("region", { name: "Preview" });
  const templateTabs = dialog.getByRole("tablist", { name: "Template editor" });
  const previewTabs = dialog.getByRole("tablist", { name: "Preview" });
  await expect(templatePane.getByText("Template", { exact: true })).toBeVisible();
  await expect(previewPane.getByText("Preview", { exact: true })).toBeVisible();
  await expect(templateTabs.getByRole("tab", { name: "Front" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await templateTabs.getByRole("tab", { name: "Styling" }).click();
  const templateCss = dialog.getByLabel("Template CSS");
  await expect(templateCss).toBeVisible();
  await templateCss.fill(".card { background: rgb(10, 20, 30); }");
  await templateTabs.getByRole("tab", { name: "Front" }).click();
  // Template CSS is scoped to the preview, not the workbench.
  await expect(
    previewPane.locator(".card").first(),
  ).toHaveCSS("background-color", "rgb(10, 20, 30)");

  // Dragging the divider widens the template half.
  const before = await templatePane.boundingBox();
  const divider = dialog.getByRole("separator", {
    name: "Resize template and preview",
  });
  const handle = await divider.boundingBox();
  expect(before).not.toBeNull();
  expect(handle).not.toBeNull();
  const startX = handle!.x + handle!.width / 2;
  const startY = handle!.y + handle!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 100, startY, { steps: 5 });
  await page.mouse.up();
  const after = await templatePane.boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 40);

  // The preview half has its own Front/Back tabs and options.
  await expect(previewTabs.getByRole("tab", { name: "Front" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await previewTabs.getByRole("tab", { name: "Back" }).click();
  await expect(previewPane.getByText("Empty back")).toBeVisible();
  await previewPane.getByRole("button", { name: "Preview options" }).click();
  const previewMenu = dialog.getByRole("menu", { name: "Preview options" });
  const fill = previewMenu.getByRole("menuitemcheckbox", {
    name: "Fill Empty Fields",
  });
  await expect(fill).toHaveAttribute("aria-checked", "false");
  await fill.click();
  await expect(fill).toHaveAttribute("aria-checked", "true");
  await previewTabs.getByRole("tab", { name: "Front" }).click();
  await expect(previewPane.getByText("front", { exact: true })).toBeVisible();
  await previewMenu
    .getByRole("menuitemcheckbox", { name: "Night Mode" })
    .click();
  await expect(
    previewMenu.getByRole("menuitemcheckbox", { name: "Night Mode" }),
  ).toHaveAttribute("aria-checked", "true");
  await previewPane.getByRole("button", { name: "Preview options" }).click();
  await expect(previewMenu).toHaveCount(0);

  // The swap control cycles Both -> Preview only -> Template only -> Both.
  const swap = dialog.getByRole("button", { name: "Toggle preview layout" });
  await swap.click();
  await expect(templatePane).toHaveCount(0);
  await expect(previewPane).toBeVisible();
  await swap.click();
  await expect(previewPane).toHaveCount(0);
  await expect(templatePane).toBeVisible();
  await swap.click();
  await expect(templatePane).toBeVisible();
  await expect(previewPane).toBeVisible();

  // Card type, Generate, and the Yes/No answer toggle share the bottom row;
  // Save and Cancel sit at its right.
  await expect(dialog.getByLabel("Generate")).toBeVisible();
  const answerMode = dialog.getByRole("group", { name: "Type the answer" });
  await answerMode.getByRole("button", { name: "Yes" }).click();
  await expect(
    answerMode.getByRole("button", { name: "Yes" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    answerMode.getByRole("button", { name: "No" }),
  ).toHaveAttribute("aria-pressed", "false");
  const typeCenter = (await dialog
    .getByRole("combobox", { name: "Template" })
    .boundingBox())!;
  const answerCenter = (await answerMode.boundingBox())!;
  expect(
    Math.abs(
      typeCenter.y +
        typeCenter.height / 2 -
        (answerCenter.y + answerCenter.height / 2),
    ),
  ).toBeLessThan(4);

  // The window footer carries the card options and Save/Cancel.
  await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();

  // Dragging the title bar moves the floating window.
  const startBox = await dialog.boundingBox();
  const headerBox = await dialog.locator("header").first().boundingBox();
  expect(startBox).not.toBeNull();
  expect(headerBox).not.toBeNull();
  const grabX = headerBox!.x + 60;
  const grabY = headerBox!.y + headerBox!.height / 2;
  await page.mouse.move(grabX, grabY);
  await page.mouse.down();
  await page.mouse.move(grabX - 60, grabY - 40, { steps: 5 });
  await page.mouse.up();
  const movedBox = await dialog.boundingBox();
  expect(movedBox!.x).toBeLessThan(startBox!.x - 30);
  expect(movedBox!.y).toBeLessThan(startBox!.y - 20);

  // The window also detaches into its own browser window.
  const popupPromise = page.waitForEvent("popup");
  await dialog.getByRole("button", { name: "Detach window" }).click();
  const popup = await popupPromise;
  await expect(
    popup.getByRole("tablist", { name: "Template editor" }),
  ).toBeVisible();
  await expect(
    popup.getByRole("button", { name: "Save", exact: true }),
  ).toBeVisible();
  await popup.close();
});

test("the fields window renames, adds, and saves note-type fields", async ({
  page,
  request,
}) => {
  const noteType = await createCustomBasicType(request, "Fields");
  const front = `Field front ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await chooseNoteType(page, noteType);
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Field back");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByLabel("Note type")).toBeEnabled();

  await notes.getByRole("button", { name: "Field options" }).click();
  const dialog = page.getByRole("dialog", { name: `Fields for ${noteType}` });
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.getByRole("textbox", { name: "New field name" }).fill("extra");
  await dialog.getByRole("button", { name: "Add field" }).click();
  await expect(dialog.getByRole("button", { name: /extra/ })).toBeVisible();

  await dialog.getByRole("button", { name: /front/ }).click();
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Rename field" }).fill("prompt");
  await dialog.getByRole("button", { name: "Rename field" }).click();
  await expect(dialog.getByRole("button", { name: /prompt/ })).toBeVisible();

  await dialog.getByLabel("Description").fill("Edited description");
  await dialog.getByRole("checkbox", { name: /RTL/ }).check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await expectFieldValue(
    notes.getByRole("textbox", { name: /prompt/i }),
    front,
  );
  await expect(notes.getByRole("textbox", { name: /extra/i })).toBeVisible();
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Field options" })).toBeVisible();

  await notes.getByRole("button", { name: "Field options" }).click();
  const reopened = page.getByRole("dialog", { name: `Fields for ${noteType}` });
  await expect(reopened.getByRole("button", { name: /prompt/ })).toBeVisible();
  await expect(reopened.getByLabel("Description")).toHaveValue("Edited description");
  await reopened.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("a saved Multiple Choice note explains a refused type change", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: /^Multiple Choice/ }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await notes.getByRole("textbox", { name: "front" }).fill("MC blocked prompt");
  await notes.getByRole("textbox", { name: "choice_1" }).fill("Correct");
  await notes.getByRole("textbox", { name: "choice_2" }).fill("Wrong");
  await notes.getByLabel("Mark choice A correct").check();
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();

  const typeButton = notes.getByRole("button", { name: "Note type" });
  await expect(typeButton).toContainText("Multiple Choice");
  await typeButton.click();
  await picker
    .getByRole("option", { name: /^Basic \+ Reversed/ })
    .click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  const message = picker.getByRole("alertdialog", {
    name: "Cannot change note type",
  });
  await expect(message).toBeVisible();
  await expect(message).toContainText(
    "Multiple Choice notes can only change between Multiple Choice variants.",
  );
  await expect(message).toContainText(
    "The note keeps its current type: Multiple Choice.",
  );
  await expect(picker).toBeVisible();

  await message.getByRole("button", { name: "Close" }).click();
  await expect(message).toHaveCount(0);
  await expect(picker).toBeVisible();
  await expect(
    picker.getByRole("option", { name: /^Multiple Choice/ }),
  ).toHaveAttribute("aria-selected", "true");

  await picker.getByRole("button", { name: "Cancel" }).click();
  await expect(picker).toHaveCount(0);
  await expect(typeButton).toContainText("Multiple Choice");
});
