import { expect, test } from "@playwright/test";

import { expectFieldValue, selectFieldRange } from "./support/fields";
import { imagePayload, PNG_1X1 } from "./support/media";

const DOCS = "https://example.com/docs";

async function openNotes(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  return notes;
}

test("renders inline links while preserving the raw Markdown", async ({
  page,
}) => {
  const notes = await openNotes(page);
  const front = notes.getByRole("textbox", { name: /front/i });
  const content = `A [man](${DOCS}) comes`;

  await front.fill(content);
  await expectFieldValue(front, content);
  await expect(front).toContainText("A man comes");
  await expect(front).not.toContainText(DOCS);
});

test("editing the label keeps the target hidden and emptying it removes the link", async ({
  page,
}) => {
  const notes = await openNotes(page);
  const front = notes.getByRole("textbox", { name: /front/i });
  const content = `A [man](${DOCS}) comes`;

  await front.fill(content);
  await front.getByText("man", { exact: true }).click();
  await expect(front).not.toContainText(DOCS);
  // Put the caret after the label, then delete its three letters. The link is
  // removed as soon as the label is empty.
  await selectFieldRange(front, 6, 6);
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expectFieldValue(front, "A  comes");
  await expect(front).toContainText("A  comes");
});

test("the field source toggle reveals the Markdown without changing it", async ({
  page,
}) => {
  const notes = await openNotes(page);
  const front = notes.getByRole("textbox", { name: /front/i });
  const content = `A [man](${DOCS}) comes`;
  await front.fill(content);

  const toggle = notes.getByRole("button", { name: /front Markdown source/i });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(front).toContainText(`[man](${DOCS})`);
  await expectFieldValue(front, content);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(front).toContainText("A man comes");
  await expect(front).not.toContainText(DOCS);
});

test("Ctrl+click on a rendered media link opens the media viewer", async ({
  page,
  request,
}) => {
  const uploaded = await request.post("/api/v1/media", {
    multipart: {
      file: imagePayload("linked.png", "image/png", PNG_1X1),
    },
  });
  expect(uploaded.status()).toBe(201);
  const mediaId = (await uploaded.json()).media_id as string;

  const notes = await openNotes(page);
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill(`See [the diagram](media:${mediaId}).`);
  await front.getByText("the diagram", { exact: true }).click({
    modifiers: ["Control"],
  });

  const viewer = page.getByTestId("media-link-viewer");
  await expect(viewer).toBeVisible();
  await expect(
    viewer.locator(`img[data-media-id="${mediaId}"]`),
  ).toBeVisible();
  await viewer.getByRole("button", { name: "Close linked media" }).click();
  await expect(viewer).toHaveCount(0);
});
