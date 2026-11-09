import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

import {
  imagePayload,
  JPEG_1X1,
  PNG_1X1,
  WEBP_1X1,
} from "./support/media";

async function openMediaPanel(page: Page) {
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByPlaceholder("Type a command…").fill("Open Media panel");
  await palette.getByPlaceholder("Type a command…").press("Enter");
  await expect(palette).toBeHidden();
  const panel = page.getByTestId("media-panel");
  await expect(panel).toBeVisible();
  return panel;
}

async function uploadThroughApi(
  request: APIRequestContext,
  name: string,
  mimeType: "image/png" | "image/jpeg" | "image/webp",
  buffer: Buffer,
): Promise<string> {
  const response = await request.post("/api/v1/media", {
    multipart: { file: imagePayload(name, mimeType, buffer) },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).media_id as string;
}

async function createNoteWithMedia(
  request: APIRequestContext,
  mediaId: string,
): Promise<string> {
  const decks = await (await request.get("/api/v1/decks")).json();
  const created = await request.post("/api/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: decks[0].deck_id,
      fields: {
        front: `![image](media:${mediaId})`,
        back: "answer",
      },
    },
  });
  expect(created.status()).toBe(201);
  return (await created.json()).note_id as string;
}

test("the editor uploads an image and renders it in the preview", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill("Image card");
  await front.click();

  const chooserPromise = page.waitForEvent("filechooser");
  await notes.getByRole("button", { name: "Insert image" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(imagePayload("picker.png", "image/png", PNG_1X1));

  await expect(front).toHaveValue(/!\[picker\]\(media:[0-9a-f-]{36}\)/);
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  const image = preview.locator("img[data-media-id]").first();
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", /^blob:/);

  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByLabel("Note type")).toBeEnabled();
  await expect(preview.getByText("Image card")).toBeVisible();
});

test("dropping an image inserts a media reference", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  const back = notes.getByRole("textbox", { name: /back/i });
  await back.fill("Drop target");
  await back.click();

  await back.evaluate((element, base64) => {
    const bytes = Uint8Array.from(atob(base64), (character) =>
      character.charCodeAt(0),
    );
    const file = new File([bytes], "drop.webp", { type: "image/webp" });
    const data = new DataTransfer();
    data.items.add(file);
    element.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        dataTransfer: data,
      }),
    );
  }, WEBP_1X1.toString("base64"));

  await expect(back).toHaveValue(/media:[0-9a-f-]{36}/);
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await expect(preview.locator("img[data-media-id]").first()).toBeVisible();
});

test("the media manager protects in-use images and deletes unused ones", async ({
  page,
  request,
}) => {
  const usedId = await uploadThroughApi(
    request,
    "used.webp",
    "image/webp",
    WEBP_1X1,
  );
  await createNoteWithMedia(request, usedId);
  const unusedId = await uploadThroughApi(
    request,
    "unused.jpg",
    "image/jpeg",
    JPEG_1X1,
  );

  await page.goto("/");
  const panel = await openMediaPanel(page);

  const usedRow = panel.getByTestId(`media-row-${usedId}`);
  await expect(usedRow).toBeVisible();
  await expect(usedRow).toContainText("1 note");
  await expect(panel.getByTestId(`media-delete-${usedId}`)).toBeDisabled();

  const unusedRow = panel.getByTestId(`media-row-${unusedId}`);
  await expect(unusedRow).toBeVisible();
  await expect(unusedRow).toContainText("Unused");
  page.once("dialog", (dialog) => void dialog.accept());
  await panel.getByTestId(`media-delete-${unusedId}`).click();
  await expect(unusedRow).toHaveCount(0);

  const listing = await (await request.get("/api/v1/media")).json();
  expect(
    listing.items.some(
      (item: { media_id: string }) => item.media_id === unusedId,
    ),
  ).toBe(false);

  const refused = await request.delete(`/api/v1/media/${usedId}`);
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error.code).toBe("media_in_use");
});

test("webp images are uploaded and served with their detected type", async ({
  page,
  request,
}) => {
  const mediaId = await uploadThroughApi(
    request,
    "picture.webp",
    "image/webp",
    WEBP_1X1,
  );
  const content = await request.get(`/api/v1/media/${mediaId}/content`);
  expect(content.status()).toBe(200);
  expect(content.headers()["content-type"]).toBe("image/webp");

  await page.goto("/");
  const panel = await openMediaPanel(page);
  const row = panel.getByTestId(`media-row-${mediaId}`);
  await expect(row).toBeVisible();
  await expect(row.locator("img[data-media-id]")).toBeVisible();
});
