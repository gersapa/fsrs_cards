import { expect, test } from "@playwright/test";

/*
 * This spec must sort last: it edits the shared Basic note type, which
 * materializes a user-owned copy for the whole E2E library. Every earlier spec
 * relies on Basic keeping its stock fields, and the copy cannot be undone while
 * its notes exist.
 */

test("changing the note type on a saved note maps fields and rebuilds cards", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Library" }).click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill("change me");
  await notes.getByRole("textbox", { name: /back/i }).fill("changed");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();

  const typeButton = notes.getByRole("button", { name: "Note type" });
  await expect(typeButton).toBeEnabled();
  await typeButton.click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: /^Basic \(and reversed card\)/ }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(typeButton).toContainText("Basic (and reversed card)");
  await expect(notes.getByRole("textbox", { name: /front/i })).toHaveValue("change me");
  await expect(
    notes.getByRole("combobox", { name: "Card type" }).getByRole("option"),
  ).toHaveCount(2);
});

test("changing to a type with a different field count warns first", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Library" }).click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill("warn front");
  await notes.getByRole("textbox", { name: /back/i }).fill("warn back");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();

  const typeButton = notes.getByRole("button", { name: "Note type" });
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await typeButton.click();
  await picker.getByRole("option", { name: /^Basic \(optional reversed card\)/ }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();

  const warning = notes.getByRole("alertdialog", { name: "Change note type" });
  await expect(warning).toBeVisible();
  await expect(warning.getByText(/\(2 fields\)/)).toBeVisible();
  await expect(warning.getByText(/\(3 fields\)/)).toBeVisible();
  await warning.getByRole("button", { name: "Cancel" }).click();
  await expect(warning).toHaveCount(0);
  await expect(typeButton).toContainText("Basic");

  await typeButton.click();
  await picker.getByRole("option", { name: /^Basic \(optional reversed card\)/ }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await warning.getByRole("button", { name: "Change note type" }).click();
  await expect(typeButton).toContainText("Basic (optional reversed card)");
  await expect(notes.getByRole("textbox", { name: /add_reverse/i })).toBeVisible();
});

test("the card types window adds, edits, and removes a card type", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Library" }).click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill("card front");
  await notes.getByRole("textbox", { name: /back/i }).fill("card back");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Save" })).toBeVisible();

  await notes.getByRole("button", { name: "Card type options" }).click();
  const dialog = notes.getByRole("dialog", { name: "Card types for Basic" });
  await dialog.getByRole("button", { name: /Options/ }).click();
  await dialog.getByRole("menuitem", { name: "Add Card Type…" }).click();
  await dialog.getByLabel("New card type name").fill("Reverse");
  await dialog.getByRole("button", { name: "Add card type" }).click();
  await dialog
    .getByRole("combobox", { name: "Template" })
    .selectOption({ label: "2: Reverse" });
  await dialog.getByRole("textbox", { name: "Front template" }).fill("{{back}}");
  await dialog.getByRole("button", { name: "Back Template" }).click();
  await dialog.getByRole("textbox", { name: "Back template" }).fill("{{front}}");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const cardTypeSelect = notes.getByRole("combobox", { name: "Card type" });
  await expect(cardTypeSelect.getByRole("option")).toHaveCount(2);
  await cardTypeSelect.selectOption({ label: "Reverse" });
  await expect(preview.getByText("card back")).toBeVisible();

  await notes.getByRole("button", { name: "Preview", exact: true }).click();
  const previewWindow = notes.getByRole("dialog", { name: "Preview" });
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
  await dialog.getByRole("button", { name: /Options/ }).click();
  await dialog.getByRole("menuitem", { name: "Remove Card Type…" }).click();
  await dialog.getByRole("button", { name: "Remove card type" }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cardTypeSelect.getByRole("option")).toHaveCount(1);
});

test("the fields window renames, adds, and saves note-type fields", async ({ page }) => {
  const front = `Field front ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Library" }).click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Field back");
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByLabel("Note type")).toBeEnabled();

  await notes.getByRole("button", { name: "Field options" }).click();
  const dialog = notes.getByRole("dialog", { name: "Fields for Basic" });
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

  await expect(notes.getByRole("textbox", { name: /prompt/i })).toHaveValue(front);
  await expect(notes.getByRole("textbox", { name: /extra/i })).toBeVisible();
  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByRole("button", { name: "Field options" })).toBeVisible();

  await notes.getByRole("button", { name: "Field options" }).click();
  const reopened = notes.getByRole("dialog", { name: "Fields for Basic" });
  await expect(reopened.getByRole("button", { name: /prompt/ })).toBeVisible();
  await expect(reopened.getByLabel("Description")).toHaveValue("Edited description");
  await reopened.getByRole("button", { name: "Close", exact: true }).click();
});
