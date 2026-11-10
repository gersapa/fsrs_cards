import { expect, test, type Locator } from "@playwright/test";

import { PNG_1X1 } from "./support/media";

async function chooseNoteType(notes: Locator, name: string) {
  await notes.getByRole("button", { name: "Note type" }).click();
  const picker = notes.getByRole("dialog", { name: "Choose Note Type" });
  await picker.getByRole("option", { name: new RegExp(`^${name}`) }).click();
  await picker.getByRole("button", { name: "Choose", exact: true }).click();
  await expect(picker).toHaveCount(0);
}

test("an Image Occlusion note uploads an image, draws a mask, and saves", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await expect(notes).toBeVisible();

  await notes.getByRole("button", { name: "New", exact: true }).click();
  await chooseNoteType(notes, "Image Occlusion");
  const editor = notes.getByTestId("image-occlusion-editor");
  await expect(editor).toBeVisible();

  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await editor.getByTestId("occlusion-image-input").setInputFiles({
    name: "cell.png",
    mimeType: "image/png",
    buffer: PNG_1X1,
  });
  const surface = editor.getByTestId("occlusion-surface");
  await expect(surface).toBeVisible();
  await expect(editor.locator("img[data-media-id]")).toBeVisible();

  const box = await surface.boundingBox();
  expect(box).not.toBeNull();
  if (!box) {
    return;
  }
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(editor.getByText(/1 mask/)).toBeVisible();

  // The new shape is selected with resize handles, so it can be changed
  // immediately instead of staying at the drawn size.
  const handle = editor.locator('[data-handle="se"]');
  await expect(handle).toHaveCount(1);
  const handleBox = await handle.boundingBox();
  expect(handleBox).not.toBeNull();
  if (handleBox) {
    await page.mouse.move(
      handleBox.x + handleBox.width / 2,
      handleBox.y + handleBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(handleBox.x - 40, handleBox.y - 40, { steps: 5 });
    await page.mouse.up();
  }
  await expect(editor.getByText(/1 mask/)).toBeVisible();

  await editor.getByRole("button", { name: "Delete selected" }).click();
  await expect(editor.getByText(/0 masks/)).toBeVisible();

  await editor.getByTestId("occlusion-surface").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Control+z");
  await expect(editor.getByText(/1 mask/)).toBeVisible();

  await editor.getByLabel("Header").fill("Cell");
  await notes.getByRole("button", { name: "Save", exact: true }).click();

  await expect(preview.getByTestId("occlusion-card").first()).toBeVisible();
  await expect(preview.getByText("Cell").first()).toBeVisible();
  await expect(preview.locator('[data-hidden="true"]')).toHaveCount(1);
});
