import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "./fixtures/test";

import { openActivityPanel } from "./support/activity";
import {
  expectFieldValue,
  fieldValue,
  selectFieldRange,
} from "./support/fields";
import {
  imagePayload,
  JPEG_1X1,
  mp4WithVideo,
  PNG_1X1,
  pngWithMarker,
  solidPng,
  wavPcm,
  WEBP_1X1,
} from "./support/media";
import {
  createCard,
  createDeck,
  endSession,
  getActiveSession,
  startSession,
} from "./support/sessions";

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
  mimeType: string,
  buffer: Buffer,
): Promise<string> {
  const response = await request.post("/v1/media", {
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
  const decks = await (await request.get("/v1/decks")).json();
  const created = await request.post("/v1/notes", {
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

/** Read the queue order the server will serve from the active set. */
async function orderedFronts(
  request: APIRequestContext,
  frontByCard: Record<string, string>,
): Promise<string[]> {
  const response = await request.get("/v1/sessions/active");
  expect(response.ok()).toBeTruthy();
  const state = (await response.json()) as {
    items: Array<{ card_id: string; ordinal: number }>;
  };
  return [...state.items]
    .sort((left, right) => left.ordinal - right.ordinal)
    .map((item) => frontByCard[item.card_id]!)
    .filter(Boolean);
}

/** Let the Review history key listener rebind after a card advance. */
async function settleReviewFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

// A failed assertion must not leave an active session behind for the specs
// that share this library.
test.afterEach(async ({ request }) => {
  const active = await getActiveSession(request);
  if (active) {
    await endSession(request, active.session.session_id);
  }
});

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
  await notes.getByRole("button", { name: "Insert media" }).click();
  await page.getByTestId("editor-upload-media").click();
  const chooser = await chooserPromise;
  await chooser.setFiles(imagePayload("picker.png", "image/png", PNG_1X1));

  await expectFieldValue(front, /!\[picker\]\(media:[0-9a-f-]{36}\)/);
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  const image = preview.locator("img[data-media-id]").first();
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", /^blob:/);

  await notes.getByRole("button", { name: "Save" }).click();
  await expect(notes.getByLabel("Note type")).toBeEnabled();
  await expect(preview.getByText("Image card")).toBeVisible();
});

test("the editor uploads video and audio and renders inline players", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill("Media card");
  await front.click();

  let chooserPromise = page.waitForEvent("filechooser");
  await notes.getByRole("button", { name: "Insert media" }).click();
  await page.getByTestId("editor-upload-media").click();
  let chooser = await chooserPromise;
  await chooser.setFiles(
    imagePayload("clip.mp4", "video/mp4", mp4WithVideo(320, 240, 1000)),
  );
  await expectFieldValue(front, /!\[clip\]\(media:[0-9a-f-]{36}\)/);
  const preview = notes.getByRole("complementary", { name: "Note preview" });
  const video = preview.locator("video[data-media-id]").first();
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("controls", "");

  chooserPromise = page.waitForEvent("filechooser");
  await notes.getByRole("button", { name: "Insert media" }).click();
  await page.getByTestId("editor-upload-media").click();
  chooser = await chooserPromise;
  await chooser.setFiles(imagePayload("tone.wav", "audio/wav", wavPcm()));
  const audio = preview.locator("audio[data-media-id]").first();
  await expect(audio).toBeVisible();
  await expect(audio).toHaveAttribute("controls", "");
});

test("the editor inserts existing library media from the picker", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const token = `pick-${stamp}`;
  // Upload de-duplicates by content, so the picker's search token must be part
  // of the bytes, not just the filename, to stay independent of earlier tests
  // on this worker.
  const imageId = await uploadThroughApi(
    request,
    `${token}-diagram.png`,
    "image/png",
    pngWithMarker(token),
  );
  const videoId = await uploadThroughApi(
    request,
    `${token}-clip.mp4`,
    "video/mp4",
    mp4WithVideo(320, 240, 1000 + (stamp % 500)),
  );
  const audioId = await uploadThroughApi(
    request,
    `${token}-tone.wav`,
    "audio/wav",
    wavPcm(8820, 44100, 1, 16, token),
  );

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  const front = notes.getByRole("textbox", { name: /front/i });
  await front.fill(`Library media card ${token}`);
  await front.click();

  async function insertFromLibrary(
    kind: "Images" | "Video" | "Audio",
    mediaId: string,
  ) {
    await front.click();
    await notes.getByRole("button", { name: "Insert media" }).click();
    await expect(page.getByTestId("editor-media-menu")).toBeVisible();
    await page.getByTestId("editor-insert-from-library").click();
    const picker = page.getByRole("dialog", {
      name: "Insert media from library",
    });
    await expect(picker).toBeVisible();
    const kindValue =
      kind === "Images" ? "image" : kind === "Video" ? "video" : "audio";
    const settled = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/v1/media" &&
        url.searchParams.get("q") === token &&
        url.searchParams.get("kind") === kindValue
      );
    });
    await picker.getByLabel("Search media").fill(token);
    await picker.getByLabel("Media kind").selectOption({ label: kind });
    await settled;
    const tile = picker.getByTestId(`media-picker-item-${mediaId}`);
    await expect(tile).toBeVisible();
    const insert = picker.getByRole("button", { name: "Insert", exact: true });
    // A debounced search refresh can clear the tile selection after the click;
    // retry until the Insert action enables.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await tile.click();
        await expect(insert).toBeEnabled({ timeout: 2_000 });
        break;
      } catch (error) {
        if (attempt === 2) {
          throw error;
        }
      }
    }
    await insert.click();
    await expect(picker).toBeHidden();
  }

  const preview = notes.getByRole("complementary", { name: "Note preview" });

  await insertFromLibrary("Images", imageId);
  await expectFieldValue(
    front,
    new RegExp(`!\\[[^\\]]*\\]\\(media:${imageId}\\)`),
  );
  await expect(preview.locator(`img[data-media-id="${imageId}"]`)).toBeVisible();

  await insertFromLibrary("Video", videoId);
  await expectFieldValue(
    front,
    new RegExp(`!\\[[^\\]]*\\]\\(media:${videoId}\\)`),
  );
  await expect(
    preview.locator(`video[data-media-id="${videoId}"]`),
  ).toBeVisible();

  await insertFromLibrary("Audio", audioId);
  await expectFieldValue(
    front,
    new RegExp(`!\\[[^\\]]*\\]\\(media:${audioId}\\)`),
  );
  await expect(
    preview.locator(`audio[data-media-id="${audioId}"]`),
  ).toBeVisible();

  await front.press("Control+z");
  await expectFieldValue(front, new RegExp(`^(?!.*media:${audioId}).*$`, "s"));
});

test("the media library lists video and audio with duration", async ({
  page,
  request,
}) => {
  const token = `av-${Date.now()}`;
  const videoId = await uploadThroughApi(
    request,
    `${token}-clip.mp4`,
    "video/mp4",
    mp4WithVideo(320, 240, 2000),
  );
  const audioId = await uploadThroughApi(
    request,
    `${token}-tone.wav`,
    "audio/wav",
    wavPcm(8820, 44100, 1, 16, token),
  );

  await page.goto("/");
  const panel = await openMediaPanel(page);
  const search = panel.getByLabel("Search media names and tags");
  await search.fill(token);
  await search.press("Enter");
  await expect(panel.getByTestId(`media-row-${videoId}`)).toBeVisible();
  await expect(panel.getByTestId(`media-row-${videoId}`)).toContainText(
    "00:02",
  );

  await panel.getByRole("tab", { name: /Video/ }).click();
  await expect(panel.getByTestId(`media-row-${videoId}`)).toBeVisible();
  await panel.getByRole("tab", { name: /Audio/ }).click();
  await expect(panel.getByTestId(`media-row-${audioId}`)).toBeVisible();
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

  await expectFieldValue(back, /media:[0-9a-f-]{36}/);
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
  await panel.getByTestId(`media-delete-${unusedId}`).click();
  const dialog = page.getByTestId("media-delete-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Move this media item to the Recycle Bin?");
  await page.getByTestId("media-delete-cancel").click();
  await expect(dialog).toHaveCount(0);
  await expect(unusedRow).toBeVisible();

  await panel.getByTestId(`media-delete-${unusedId}`).click();
  await page.getByTestId("media-delete-confirm").click();
  await expect(unusedRow).toHaveCount(0);

  const listing = await (await request.get("/v1/media")).json();
  expect(
    listing.items.some(
      (item: { media_id: string }) => item.media_id === unusedId,
    ),
  ).toBe(false);
  const bin = await (await request.get("/v1/media?deleted=true")).json();
  expect(
    bin.items.some((item: { media_id: string }) => item.media_id === unusedId),
  ).toBe(true);

  const refused = await request.delete(`/v1/media/${usedId}`);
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
  const content = await request.get(`/v1/media/${mediaId}/content`);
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
  const search = panel.getByLabel("Search media names and tags");
  await search.fill(token);
  await search.press("Enter");
  await expect(panel.getByTestId(`media-row-${ids[0]}`)).toBeVisible();

  await panel.getByRole("button", { name: /^Name/ }).click();
  await expect(
    panel.locator("tbody tr").first().getByText(`${token}-alpha.png`),
  ).toBeVisible();

  await panel.getByRole("tab", { name: /Audio/ }).click();
  await expect(panel.getByTestId("media-empty")).toContainText(
    "No media matches these filters.",
  );
  await panel.getByRole("tab", { name: /Video/ }).click();
  await expect(panel.getByTestId("media-empty")).toContainText(
    "No media matches these filters.",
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
  // Escape dismisses a hover preview even though the row is not focused.
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);

  await page.mouse.move(2, 2);
  await row.hover();
  await expect(preview).toBeVisible();
  await page.mouse.move(2, 2);
  await expect(preview).toHaveCount(0);

  await row.dblclick();
  const details = panel.getByRole("complementary", { name: "Media details" });
  await expect(details).toBeVisible();
  await details.getByRole("tab", { name: "Used by" }).click();
  await expect(details).toContainText("Spanish verbs");
  await details.getByRole("button", { name: "Open note" }).click();
  const notes = page.getByTestId("notes-panel");
  await expect(notes).toBeVisible();
  await expectFieldValue(
    notes.getByRole("textbox", { name: /front/i }),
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
  await panel.getByLabel("Search media names and tags").fill(token);
  await panel.getByLabel("Search media names and tags").press("Enter");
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
  await page.keyboard.press("Delete");
  const dialog = page.getByTestId("media-delete-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("1 in-use item(s) will be kept");
  await page.getByTestId("media-delete-cancel").click();
  await expect(panel.getByTestId(`media-row-${free}`)).toBeVisible();

  await page.keyboard.press("Delete");
  await page.getByTestId("media-delete-confirm").click();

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

test("the editor links selected field text to a library image", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const token = `linked-${stamp}`;
  const mediaId = await uploadThroughApi(
    request,
    `${token}.png`,
    "image/png",
    pngWithMarker(token),
  );

  await page.goto("/");
  await page.getByTestId("notes-shortcut").click();
  const notes = page.getByTestId("notes-panel");
  // Earlier files may leave another note type as the last-used draft.
  await notes.getByRole("button", { name: "New", exact: true }).click();
  await notes.getByRole("button", { name: "Note type" }).click();
  const typePicker = notes.getByRole("dialog", { name: "Choose Note Type" });
  // The option's accessible name appends the note count, so anchor the stock
  // Basic name and let its count follow.
  await typePicker
    .getByRole("option", { name: /^Basic \d+ notes?$/ })
    .click();
  await typePicker
    .getByRole("button", { name: "Choose", exact: true })
    .click();
  await notes.getByLabel("Note deck").selectOption({ label: "Default" });
  await notes.getByRole("textbox", { name: /front/i }).fill(`Link card ${stamp}`);
  const back = notes.getByRole("textbox", { name: /back/i });
  const linkedText = "open explanation";
  await back.fill(`Background context. ${linkedText} for the diagram.`);

  const backValue = await fieldValue(back);
  const selectionStart = backValue.indexOf(linkedText);
  // Include the following space, as a double-click does.
  await selectFieldRange(
    back,
    selectionStart,
    selectionStart + linkedText.length + 1,
  );

  await notes.getByRole("button", { name: "Link selection to media" }).click();
  const picker = page.getByRole("dialog", { name: "Link to media" });
  await expect(picker).toBeVisible();
  const settled = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/v1/media" && url.searchParams.get("q") === token
    );
  });
  await picker.getByLabel("Search media").fill(token);
  await settled;
  const tile = picker.getByTestId(`media-picker-item-${mediaId}`);
  await expect(tile).toBeVisible();
  const linkButton = picker.getByRole("button", {
    name: "Link",
    exact: true,
  });
  // A debounced search refresh can clear the tile selection after the click;
  // retry until the Link action enables.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await tile.click();
      await expect(linkButton).toBeEnabled({ timeout: 2_000 });
      break;
    } catch (error) {
      if (attempt === 2) {
        throw error;
      }
    }
  }
  await linkButton.click();
  await expect(picker).toHaveCount(0);

  await expectFieldValue(
    back,
    `Background context. [${linkedText}](media:${mediaId}) for the diagram.`,
  );

  // The insertion is one undo step; undo restores the text before the link.
  const undo = notes.getByRole("button", { name: "Undo field edit" });
  const redo = notes.getByRole("button", { name: "Redo field edit" });
  await undo.click();
  await expectFieldValue(
    back,
    `Background context. ${linkedText} for the diagram.`,
  );
  await redo.click();
  await expectFieldValue(
    back,
    `Background context. [${linkedText}](media:${mediaId}) for the diagram.`,
  );

  // The keyboard path shares the same history.
  await back.click();
  await page.keyboard.press("Control+z");
  await expectFieldValue(
    back,
    `Background context. ${linkedText} for the diagram.`,
  );
  await page.keyboard.press("Control+Shift+z");
  await expectFieldValue(
    back,
    `Background context. [${linkedText}](media:${mediaId}) for the diagram.`,
  );

  const preview = notes.getByRole("complementary", { name: "Note preview" });
  await preview.getByRole("tab", { name: "Back" }).click();
  await preview.getByRole("link", { name: linkedText }).click();
  const viewer = page.getByTestId("media-link-viewer");
  await expect(viewer).toBeVisible();
  await expect(viewer.locator(`img[data-media-id="${mediaId}"]`)).toBeVisible();
  await viewer.getByRole("button", { name: "Close linked media" }).click();
  await expect(viewer).toHaveCount(0);
});

test("a media link opens a floating image during review", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const token = `review-link-${stamp}`;
  const mediaId = await uploadThroughApi(
    request,
    `${token}.png`,
    "image/png",
    pngWithMarker(token),
  );
  const deckId = await createDeck(request, `Media link deck ${stamp}`);
  const created = await request.post("/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: {
        front: `Linked review card ${stamp}`,
        back: `See [the diagram](media:${mediaId}) for the explanation.`,
      },
    },
  });
  expect(created.status()).toBe(201);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(`Linked review card ${stamp}`)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("link", { name: "the diagram" }).click();

  const viewer = page.getByTestId("media-link-viewer");
  await expect(viewer).toBeVisible();
  await expect(viewer.locator(`img[data-media-id="${mediaId}"]`)).toBeVisible();
  await viewer.getByRole("button", { name: "Close linked media" }).click();
  await expect(viewer).toHaveCount(0);
});

test("the media link viewer zooms, pans, and resets", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const mediaId = await uploadThroughApi(
    request,
    `zoom-${stamp}.png`,
    "image/png",
    solidPng(1000, 800, [40, 90, 160]),
  );
  const deckId = await createDeck(request, `Zoom viewer deck ${stamp}`);
  const created = await request.post("/v1/notes", {
    data: {
      note_type: "basic",
      deck_id: deckId,
      fields: {
        front: `Zoom viewer card ${stamp}`,
        back: `See [the zoom image](media:${mediaId}).`,
      },
    },
  });
  expect(created.status()).toBe(201);
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(`Zoom viewer card ${stamp}`)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("link", { name: "the zoom image" }).click();

  const viewer = page.getByTestId("media-link-viewer");
  await expect(viewer).toBeVisible();
  const zoomable = viewer.getByTestId("zoomable-image");
  const level = viewer.getByTestId("zoom-level");
  await expect(zoomable).toBeVisible();
  await expect(level).toHaveText("100%");

  // Toolbar zoom and reset.
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect(level).toHaveText("125%");
  await viewer.getByRole("button", { name: "Zoom out" }).click();
  await expect(level).toHaveText("100%");
  await expect(
    viewer.getByRole("button", { name: "Reset zoom" }),
  ).toBeDisabled();

  // Ctrl/Cmd+plus/minus/zero keyboard zoom.
  await zoomable.click();
  await page.keyboard.down("Control");
  await page.keyboard.press("=");
  await page.keyboard.up("Control");
  await expect
    .poll(async () => Number(await zoomable.getAttribute("data-zoom")))
    .toBeGreaterThan(1);
  await page.keyboard.down("Control");
  await page.keyboard.press("0");
  await page.keyboard.up("Control");
  await expect
    .poll(async () => Number(await zoomable.getAttribute("data-zoom")))
    .toBe(1);

  // Ctrl/Cmd+wheel zooms at the pointer; a plain wheel pans.
  const box = await zoomable.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -240);
  await page.keyboard.up("Control");
  await expect
    .poll(async () => Number(await zoomable.getAttribute("data-zoom")))
    .toBeGreaterThan(1);

  const panBefore = Number(await zoomable.getAttribute("data-pan-y"));
  await page.mouse.wheel(0, 120);
  await expect
    .poll(async () => Number(await zoomable.getAttribute("data-pan-y")))
    .not.toBe(panBefore);

  // Drag-to-pan, then double-click back to fit.
  const panStart = Number(await zoomable.getAttribute("data-pan-x"));
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 80, box!.y + box!.height / 2 + 40);
  await page.mouse.up();
  await expect
    .poll(async () => Number(await zoomable.getAttribute("data-pan-x")))
    .not.toBe(panStart);

  await zoomable.dblclick();
  await expect
    .poll(async () => Number(await zoomable.getAttribute("data-zoom")))
    .toBe(1);

  // Escape is owned by the floating window.
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
});

test("the media library image preview opens the zoomable viewer", async ({
  page,
  request,
}) => {
  const mediaId = await uploadThroughApi(
    request,
    `details-${Date.now()}.png`,
    "image/png",
    solidPng(1000, 800, [30, 80, 140]),
  );

  await page.goto("/");
  const panel = await openMediaPanel(page);
  const row = panel.getByTestId(`media-row-${mediaId}`);
  await expect(row).toBeVisible();
  await row.click({ button: "right" });
  const menu = page.getByTestId("media-row-menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Show details" }).click();
  const details = panel.getByRole("complementary", { name: "Media details" });
  await expect(details).toBeVisible();
  await details
    .getByRole("button", { name: /in the image viewer/ })
    .click();

  const viewer = page.getByTestId("media-link-viewer");
  await expect(viewer).toBeVisible();
  await expect(viewer.getByTestId("zoomable-image")).toBeVisible();
  await expect(viewer.getByTestId("zoom-level")).toHaveText("100%");
  await viewer.getByRole("button", { name: "Close linked media" }).click();
  await expect(viewer).toHaveCount(0);
});

test("double-clicking an inline review image opens a natural-size viewer", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const mediaId = await uploadThroughApi(
    request,
    `inline-${stamp}.png`,
    "image/png",
    solidPng(640, 480, [40, 90, 160]),
  );
  const deckId = await createDeck(request, `Inline image deck ${stamp}`);
  await createCard(
    request,
    deckId,
    `Inline image card ${stamp}\n\n![diagram](media:${mediaId})`,
    "Answer",
  );
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  const inline = review.locator(
    `[data-card-side="front"] img[data-media-kind="image"][data-media-id="${mediaId}"]`,
  );
  await expect(inline).toBeVisible();
  await expect
    .poll(async () =>
      inline.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBe(640);
  await inline.dblclick();

  const viewer = page.getByTestId("media-image-viewer");
  await expect(viewer).toBeVisible();
  await expect(viewer.getByTestId("zoom-level")).toHaveText("100%");
  const stage = viewer.getByTestId("zoomable-image-stage");
  await expect(stage).toBeVisible();
  const stageBox = await stage.boundingBox();
  expect(stageBox?.width ?? 0).toBeGreaterThanOrEqual(639);
  expect(stageBox?.width ?? 0).toBeLessThanOrEqual(641);
  expect(stageBox?.height ?? 0).toBeGreaterThanOrEqual(479);
  expect(stageBox?.height ?? 0).toBeLessThanOrEqual(481);
  const box = await viewer.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(657);
  expect(box?.width ?? 0).toBeLessThanOrEqual(659);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(532);
  expect(box?.height ?? 0).toBeLessThanOrEqual(534);

  // The viewer is owned by the panel, not the front subtree.
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(viewer).toBeVisible();
  await expect(inline).toHaveCount(0);

  const zoomable = viewer.getByTestId("zoomable-image");
  await zoomable.click();
  await page.keyboard.down("Control");
  await page.keyboard.press("=");
  await page.keyboard.up("Control");
  await expect
    .poll(async () => Number(await zoomable.getAttribute("data-zoom")))
    .toBeGreaterThan(1);
  await page.keyboard.down("Control");
  await page.keyboard.press("0");
  await page.keyboard.up("Control");
  await expect
    .poll(async () => Number(await zoomable.getAttribute("data-zoom")))
    .toBe(1);
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
});

test("an oversized inline review image opens capped", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const mediaId = await uploadThroughApi(
    request,
    `inline-large-${stamp}.png`,
    "image/png",
    solidPng(2400, 1600, [30, 80, 140]),
  );
  const deckId = await createDeck(request, `Inline large deck ${stamp}`);
  await createCard(
    request,
    deckId,
    `Large inline card ${stamp}\n\n![large](media:${mediaId})`,
    "Answer",
  );
  await startSession(request, deckId);

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  const inline = review.locator(
    `[data-card-side="front"] img[data-media-kind="image"][data-media-id="${mediaId}"]`,
  );
  await expect(inline).toBeVisible();
  await expect
    .poll(async () =>
      inline.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBe(2400);
  await inline.dblclick();

  const viewer = page.getByTestId("media-image-viewer");
  await expect(viewer).toBeVisible();
  await expect(viewer.getByTestId("zoom-level")).toHaveText("100%");
  const viewport = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const expectedWidth = Math.min(viewport.width * 0.9, viewport.width - 16);
  const expectedHeight = Math.min(viewport.height * 0.9, viewport.height - 16);
  const box = await viewer.boundingBox();
  expect(Math.abs((box?.width ?? 0) - expectedWidth)).toBeLessThanOrEqual(1);
  expect(Math.abs((box?.height ?? 0) - expectedHeight)).toBeLessThanOrEqual(1);
  const stageBox = await viewer
    .getByTestId("zoomable-image-stage")
    .boundingBox();
  expect(stageBox?.width ?? 0).toBeLessThan(2400);
  expect(stageBox?.height ?? 0).toBeLessThan(1600);
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
});

test("a past-card inline image opens at the floor and survives a side flip", async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const mediaId = await uploadThroughApi(
    request,
    `inline-peek-${stamp}.png`,
    "image/png",
    solidPng(120, 80, [60, 120, 180]),
  );
  const deckId = await createDeck(request, `Inline peek deck ${stamp}`);
  const frontA = `Peek A ${stamp}`;
  const frontB = `Peek B ${stamp}`;
  const cardA = await createCard(
    request,
    deckId,
    frontA,
    `Back A\n\n![small](media:${mediaId})`,
  );
  const cardB = await createCard(
    request,
    deckId,
    frontB,
    `Back B\n\n![small](media:${mediaId})`,
  );
  await startSession(request, deckId);
  const [first, second] = await orderedFronts(request, {
    [cardA]: frontA,
    [cardB]: frontB,
  });

  await page.goto("/");
  await openActivityPanel(page, "Review", "Review");
  const review = page.getByTestId("review-panel");
  await expect(review.getByText(first!)).toBeVisible();
  await review.getByRole("button", { name: "Show answer" }).click();
  await review.getByRole("button", { name: /Good/ }).click();

  const next = review.getByTestId("review-next");
  await Promise.race([
    review.getByText(second!).waitFor({ state: "visible" }),
    next.waitFor({ state: "visible" }),
  ]);
  if (await next.isVisible()) {
    await next.click();
  }
  await expect(review.getByText(second!)).toBeVisible();
  await settleReviewFrame(page);
  await page.keyboard.press("ArrowLeft");

  await expect(review.getByTestId("review-peek")).toBeVisible();
  const peekCard = review.getByTestId("review-peek-card");
  const inline = peekCard.locator(`img[data-media-id="${mediaId}"]`);
  await expect(inline).toBeVisible();
  await expect
    .poll(async () =>
      inline.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBe(120);
  await inline.dblclick();

  const viewer = page.getByTestId("media-image-viewer");
  await expect(viewer).toBeVisible();
  const box = await viewer.boundingBox();
  expect(Math.abs((box?.width ?? 0) - 320)).toBeLessThanOrEqual(1);
  expect(Math.abs((box?.height ?? 0) - 240)).toBeLessThanOrEqual(1);
  const stageBox = await viewer
    .getByTestId("zoomable-image-stage")
    .boundingBox();
  expect(Math.abs((stageBox?.width ?? 0) - 120)).toBeLessThanOrEqual(1);
  expect(Math.abs((stageBox?.height ?? 0) - 80)).toBeLessThanOrEqual(1);

  await review.getByTestId("review-peek-side-front").click();
  await expect(viewer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
});
