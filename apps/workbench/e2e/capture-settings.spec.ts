import { expect, test } from "./fixtures/test";

test("Capture shortcuts settings turn the cloze sugar off", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeAttached();
  await page
    .getByRole("button", { name: "Settings", exact: true })
    .click();

  const settings = page.getByTestId("settings-panel");
  const section = settings.getByTestId("capture-settings");
  await expect(section).toBeVisible();
  const cloze = section.getByRole("checkbox", {
    name: /Turn ==answer/,
  });
  await expect(cloze).toBeChecked();
  await cloze.uncheck();
  await expect(cloze).not.toBeChecked();

  await page.getByTestId("add-note-shortcut").click();
  const dialog = page.getByRole("dialog", { name: "Add note" });
  const question = dialog.getByRole("textbox", { name: "Front" });
  await question.fill("Color is ==red==");
  await expect(
    dialog.getByLabel("Note type").locator("option:checked"),
  ).toHaveText("Basic");
  await expect(question).toHaveValue("Color is ==red==");
});
