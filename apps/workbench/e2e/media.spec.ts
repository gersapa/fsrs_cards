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
  pngWithMarker,
  WEBP_1X1,
} from "./support/media";

async function openMediaPanel(page: Page) {
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  await page.getByRole("button", { name: /Commands/ }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await palette.getByPlaceholder("Type a command…").fill("Open Media Library panel");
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
  title = "Uses this image",
): Promise<string> {
  const decks = await (await request.get("/api/v1/decks")).json();
  const created = await request.post("/api/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: decks[0].deck_id,
      fields: {
        front: title,
        back: `![image](media:${mediaId})`,
      },
    },
  });
  expect(created.status()).toBe(201);
  return (await created.json()).note_id as string;
}

test("the activity bar opens the Media Library without duplicating it", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('[data-workbench-ready="true"]')).toBeVisible();
  const shortcut = page.getByTestId("media-shortcut");
  await expect(shortcut).toHaveAttribute("aria-label", "Media Library");
  await expect(shortcut).toHaveAttribute("aria-pressed", "false");
  await shortcut.click();
  await expect(page.getByTestId("media-panel")).toBeVisible();
  await expect(shortcut).toHaveAttribute("aria-pressed", "true");
  await shortcut.click();
  await expect(page.getByTestId("media-panel")).toHaveCount(1);
  await expect(shortcut).toHaveAttribute("aria-pressed", "true");
});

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
  await preview.getByRole("tab", { name: "Back" }).click();
  await expect(preview.locator("img[data-media-id]").first()).toBeVisible();
});

test("the media library protects in-use images and deletes unused ones", async ({
  page,
  request,
}) => {
  // A unique payload keeps this test independent of images reused by other
  // specs in the shared E2E library.
  const usedId = await uploadThroughApi(
    request,
    "used.png",
    "image/png",
    pngWithMarker(`in-use-${Date.now()}`),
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
  await expect(row.locator("img[data-media-thumbnail]")).toBeVisible();
});

test("the media library filters, searches, sorts, and switches to thumbnails", async ({
  page,
  request,
}) => {
  const token = `ui-${Date.now()}`;
  const ids = [
    await uploadThroughApi(
      request,
      `${token}-zeta.png`,
      "image/png",
      pngWithMarker(`${token}-zeta`),
    ),
    await uploadThroughApi(
      request,
      `${token}-alpha.png`,
      "image/png",
      pngWithMarker(`${token}-alpha`),
    ),
    await uploadThroughApi(
      request,
      `${token}-beta.png`,
      "image/png",
      pngWithMarker(`${token}-beta`),
    ),
  ];

  await page.goto("/");
  const panel = await openMediaPanel(page);
  const search = panel.getByLabel("Search media by name");
  await search.fill(token);
  await search.press("Enter");
  await expect(panel.getByTestId(`media-row-${ids[0]}`)).toBeVisible();

  await panel.getByRole("button", { name: /^Name/ }).click();
  await expect(
    panel.locator("tbody tr").first().getByText(`${token}-alpha.png`),
  ).toBeVisible();

  await panel.getByRole("tab", { name: /Audio/ }).click();
  await expect(panel.getByTestId("media-empty")).toContainText(
    "Audio isn’t supported yet",
  );
  await panel.getByRole("tab", { name: /Video/ }).click();
  await expect(panel.getByTestId("media-empty")).toContainText(
    "Video isn’t supported yet",
  );
  await panel.getByRole("tab", { name: /All/ }).click();

  await panel.getByRole("button", { name: "Thumbnails" }).click();
  await expect(panel.getByTestId(`media-tile-${ids[1]}`)).toBeVisible();
  await panel.getByRole("button", { name: "List" }).click();
  await expect(panel.getByTestId(`media-row-${ids[1]}`)).toBeVisible();
});

test("the media library shows hover previews and used-by details", async ({
  page,
  request,
}) => {
  const token = `detail-${Date.now()}`;
  const mediaId = await uploadThroughApi(
    request,
    `${token}.png`,
    "image/png",
    pngWithMarker(token),
  );
  await createNoteWithMedia(request, mediaId, "Spanish verbs");

  await page.goto("/");
  const panel = await openMediaPanel(page);
  const row = panel.getByTestId(`media-row-${mediaId}`);
  await expect(row).toBeVisible();

  await row.hover();
  const preview = page.getByTestId("media-hover-preview");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(`${token}.png`);
  await page.mouse.move(2, 2);
  await expect(preview).toHaveCount(0);

  await row.dblclick();
  const details = panel.getByRole("complementary", { name: "Media details" });
  await expect(details).toBeVisible();
  await expect(details).toContainText("Spanish verbs");
  await details.getByRole("button", { name: "Open note" }).click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expect(notes.getByRole("textbox", { name: /front/i })).toHaveValue(
    "Spanish verbs",
  );
});

test("the media library pages and deletes only the unused selection", async ({
  page,
  request,
}) => {
  const token = `page-${Date.now()}`;
  const ids: string[] = [];
  for (let index = 0; index < 26; index += 1) {
    ids.push(
      await uploadThroughApi(
        request,
        `${token}-${String(index).padStart(2, "0")}.png`,
        "image/png",
        pngWithMarker(`${token}-${index}`),
      ),
    );
  }
  await createNoteWithMedia(request, ids[25]!, "Paged image");

  await page.goto("/");
  const panel = await openMediaPanel(page);
  await panel.getByLabel("Search media by name").fill(token);
  await panel.getByLabel("Search media by name").press("Enter");
  await panel.getByLabel("Media per page").selectOption("25");

  await expect(panel.locator("footer")).toContainText("Showing 1–25 of 26");
  await panel.getByRole("button", { name: "Next" }).click();
  await expect(panel.locator("footer")).toContainText("Showing 26–26 of 26");
  await panel.getByRole("button", { name: "Previous" }).click();
  await expect(panel.locator("footer")).toContainText("Showing 1–25 of 26");

  const used = ids[25]!;
  const free = ids[24]!;
  await panel.getByLabel(`Select ${token}-25.png`).check();
  await panel.getByLabel(`Select ${token}-24.png`).check();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.keyboard.press("Delete");

  await expect(panel.getByTestId(`media-row-${free}`)).toHaveCount(0);
  await expect(panel.getByTestId(`media-row-${used}`)).toBeVisible();
  await expect(panel.getByTestId(`media-row-${used}`)).toContainText("1 note");
});

test("the media library row menu opens details", async ({ page, request }) => {
  const token = `menu-${Date.now()}`;
  const mediaId = await uploadThroughApi(
    request,
    `${token}.png`,
    "image/png",
    pngWithMarker(token),
  );

  await page.goto("/");
  const panel = await openMediaPanel(page);
  const row = panel.getByTestId(`media-row-${mediaId}`);
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  const menu = page.getByTestId("media-row-menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Show details" }).click();
  await expect(
    panel.getByRole("complementary", { name: "Media details" }),
  ).toBeVisible();
});
