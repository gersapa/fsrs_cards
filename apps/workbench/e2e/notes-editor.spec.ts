import { expect, test } from "@playwright/test";

test("the notes editor previews fields and edits card options", async ({ page }) => {
  const front = `Editor question ${Date.now()}`;
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Library" }).click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await expect(notes).toBeVisible();
  await expect(notes.getByLabel("Deck filter")).toHaveCount(0);

  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill(front);
  await notes.getByRole("textbox", { name: /back/i }).fill("Preview answer");
  await expect(preview.getByText(front)).toBeVisible();
  await expect(preview.getByText("Preview answer")).toHaveCount(0);
  await preview.getByRole("button", { name: "Back", exact: true }).click();
  await expect(preview.getByText("Preview answer")).toBeVisible();
  await preview.getByRole("button", { name: "Front", exact: true }).click();
  await expect(preview.getByText(front)).toBeVisible();

  const resize = notes.getByRole("separator", { name: "Resize preview" });
  const before = await preview.boundingBox();
  const handle = await resize.boundingBox();
  await page.mouse.move(handle!.x + 2, handle!.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle!.x + 140, handle!.y + 10);
  await page.mouse.up();
  const after = await preview.boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 20);

  const paneToggle = notes.getByRole("button", { name: "Cycle pane layout" });
  await paneToggle.click();
  await expect(preview).toBeVisible();
  await expect(notes.getByRole("button", { name: "Create note" })).toHaveCount(0);
  await paneToggle.click();
  await expect(preview).toHaveCount(0);
  await expect(notes.getByRole("button", { name: "Create note" })).toBeVisible();
  await paneToggle.click();
  await expect(preview).toBeVisible();
  await expect(notes.getByRole("button", { name: "Create note" })).toBeVisible();

  await notes.getByRole("button", { name: /Priority/ }).click();
  await notes.getByRole("option", { name: /Very high/ }).click();
  await expect(notes.getByRole("button", { name: /Priority/ })).toContainText(
    "Very high (5)",
  );

  await notes.getByRole("button", { name: /Retention/ }).click();
  await notes.getByRole("option", { name: "85%", exact: true }).click();
  await expect(notes.getByRole("button", { name: /Retention/ })).toContainText("85%");

  await notes.getByRole("button", { name: "Fields…" }).click();
  await notes.getByRole("menuitem", { name: /front/ }).click();
  await expect(notes.getByRole("textbox", { name: /front/i })).toBeFocused();

  await notes.getByRole("button", { name: "Cards…" }).click();
  await expect(notes.getByRole("menuitem", { name: /Forward/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await notes.getByRole("button", { name: "Create note" }).click();
  await expect(notes.getByLabel("Note type")).toBeDisabled();
  await expect(preview.getByText(front)).toBeVisible();

  await notes.getByRole("button", { name: "Cards…" }).click();
  await expect(notes.getByRole("menuitem", { name: /Forward/ })).toContainText("New");
  await expect(notes.getByRole("button", { name: "Delete card" })).toBeVisible();
  await page.keyboard.press("Escape");

  await notes.getByRole("button", { name: "Open note…" }).click();
  await notes.getByLabel("Search notes").fill(front);
  await notes.getByRole("button", { name: new RegExp(front) }).click();
  await expect(notes.getByRole("textbox", { name: /front/i })).toHaveValue(front);
});

test("the cloze editor generates preview cards and inserts cloze markers", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("activity-bar").getByRole("button", { name: "Library" }).click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New note" }).click();
  await notes.getByLabel("Note type").selectOption({ label: "Cloze" });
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

  await notes.getByRole("button", { name: "Cards…" }).click();
  await expect(notes.getByRole("menuitem", { name: /Cloze 2/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    preview.getByText("The powerhouse of the cell is the [...].", { exact: false }),
  ).toBeVisible();
});
