import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "./fixtures/test";

import {
  imagePayload,
  pngWithMarker,
  solidPng,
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
  buffer: Buffer,
): Promise<string> {
  const response = await request.post("/v1/media", {
    multipart: { file: imagePayload(name, "image/png", buffer) },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).media_id as string;
}

async function createNoteWithMedia(
  request: APIRequestContext,
  mediaId: string,
  title: string,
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

test.describe("media library maintenance", () => {
  test("columns and thumbnails resize and persist", async ({
    page,
    request,
  }) => {
    const token = `size-${Date.now()}`;
    const mediaId = await uploadThroughApi(
      request,
      `${token}.png`,
      solidPng(1200, 800, [40, 80, 120]),
    );
    await page.goto("/");
    const panel = await openMediaPanel(page);
    const search = panel.getByLabel("Search media names and tags");
    await search.fill(token);
    await search.press("Enter");
    const row = panel.getByTestId(`media-row-${mediaId}`);
    await expect(row).toBeVisible();

    await row.hover();
    const preview = page.getByTestId("media-hover-preview");
    await expect(preview).toBeVisible();
    const previewBox = (await preview.boundingBox())!;
    expect(previewBox.width).toBeLessThanOrEqual(420);
    expect(previewBox.height).toBeLessThanOrEqual(
      Math.floor(page.viewportSize()!.height * 0.55),
    );
    await page.mouse.move(2, 2);
    await expect(preview).toHaveCount(0);

    const header = panel
      .getByRole("columnheader", { name: /Name/ })
      .first();
    const before = (await header.boundingBox())!.width;
    const handle = panel.getByRole("separator", {
      name: "Resize Name column",
    });
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, {
      steps: 6,
    });
    await page.mouse.up();
    const after = (await header.boundingBox())!.width;
    expect(after).toBeGreaterThan(before + 40);
    expect(
      await page.evaluate(() =>
        localStorage.getItem("fsrs-cards.media.column-widths.v1"),
      ),
    ).toContain("name");

    await panel.getByRole("button", { name: "Thumbnails" }).click();
    const tile = panel.getByTestId(`media-tile-${mediaId}`);
    await expect(tile).toBeVisible();
    const narrow = (await tile.boundingBox())!.width;
    const slider = panel.getByLabel("Thumbnail size");
    expect(await slider.getAttribute("max")).toBe("320");
    await slider.focus();
    await page.keyboard.press("End");
    await expect
      .poll(async () => (await tile.boundingBox())!.width)
      .toBeGreaterThan(narrow + 40);

    await slider.focus();
    await page.keyboard.press("Home");
    const minWidth = (await tile.boundingBox())!.width;
    await tile.click();
    await page.keyboard.press("Control+=");
    await expect
      .poll(async () => (await tile.boundingBox())!.width)
      .toBeGreaterThan(minWidth);
    const grid = panel.getByRole("listbox", { name: "Media thumbnails" });
    await grid.dispatchEvent("wheel", { deltaY: -120, ctrlKey: true });
    await expect
      .poll(async () => (await tile.boundingBox())!.width)
      .toBeGreaterThan(minWidth);

    await page.reload();
    const reopened = await openMediaPanel(page);
    const reopenedSearch = reopened.getByLabel("Search media names and tags");
    await reopenedSearch.fill(token);
    await reopenedSearch.press("Enter");
    await reopened.getByRole("button", { name: "List" }).click();
    const reopenedHeader = reopened
      .getByRole("columnheader", { name: /Name/ })
      .first();
    expect((await reopenedHeader.boundingBox())!.width).toBeGreaterThan(
      before + 40,
    );
  });

  test("F2 and the context menu rename without breaking the note", async ({
    page,
    request,
  }) => {
    const token = `rename-${Date.now()}`;
    const mediaId = await uploadThroughApi(
      request,
      `${token}.png`,
      pngWithMarker(token),
    );
    const noteId = await createNoteWithMedia(
      request,
      mediaId,
      "Rename impact",
    );
    await page.goto("/");
    const panel = await openMediaPanel(page);
    const search = panel.getByLabel("Search media names and tags");
    await search.fill(token);
    await search.press("Enter");
    const row = panel.getByTestId(`media-row-${mediaId}`);
    await row.click();
    await page.keyboard.press("F2");
    const dialog = page.getByRole("dialog", { name: "Rename media" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Used by 1 note");
    await expect(dialog).toContainText("Rename impact");
    await dialog
      .getByRole("textbox", { name: "Name", exact: true })
      .fill("renamed-by-e2e.png");
    await dialog
      .getByRole("button", { name: "Rename", exact: true })
      .click();
    await expect(dialog).toBeHidden();
    // The rename stops matching the old search; look the row up by its new name.
    await search.fill("renamed-by-e2e.png");
    await search.press("Enter");
    await expect(row).toBeVisible();
    await expect(row).toContainText("renamed-by-e2e.png");

    const note = await (
      await request.get(`/v1/notes/${noteId}`)
    ).json();
    expect(note.fields.back).toBe(`![image](media:${mediaId})`);
    expect(
      (await request.get(`/v1/media/${mediaId}/content`)).status(),
    ).toBe(200);

    // The rename re-renders the row; dispatch the context menu directly so the
    // assertion does not race the row's replacement.
    await expect(row).toBeVisible();
    await row.dispatchEvent("contextmenu", {
      bubbles: true,
      button: 2,
      cancelable: true,
    });
    const menu = page.getByTestId("media-row-menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByText("Rename…")).toBeVisible();
    await expect(menu.getByText("Edit tags…")).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("tags filter, search, drag-to-tag, and global rename", async ({
    page,
    request,
  }) => {
    const token = `tags-${Date.now()}`;
    const ids: string[] = [];
    for (let index = 0; index < 2; index += 1) {
      ids.push(
        await uploadThroughApi(
          request,
          `${token}-${index}.png`,
          solidPng(40 + index, 30, [20, 40 + index * 20, 80]),
        ),
      );
    }
    await page.goto("/");
    const panel = await openMediaPanel(page);
    const search = panel.getByLabel("Search media names and tags");
    await search.fill(token);
    await search.press("Enter");
    const first = panel.getByTestId(`media-row-${ids[0]!}`);
    const second = panel.getByTestId(`media-row-${ids[1]!}`);
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();

    await first.getByRole("checkbox").check();
    await second.getByRole("checkbox").check();
    await first.click({ button: "right" });
    await page
      .getByTestId("media-row-menu")
      .getByText("Edit tags…")
      .click();
    const dialog = page.getByRole("dialog", { name: "Edit media tags" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Add tags").fill("anatomy");
    await dialog.getByRole("button", { name: "Save tags" }).click();
    await expect(dialog).toBeHidden();

    const anatomy = panel.getByTestId("media-tag-anatomy");
    await expect(anatomy).toBeVisible();
    await expect(anatomy).toContainText("2");

    await anatomy.click();
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await search.fill("anat");
    await search.press("Enter");
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await search.fill("");
    await search.press("Enter");
    await anatomy.click();

    await first.click();
    await first.click({ button: "right" });
    await page
      .getByTestId("media-row-menu")
      .getByText("Edit tags…")
      .click();
    const singleDialog = page.getByRole("dialog", { name: "Edit media tags" });
    await expect(singleDialog).toBeVisible();
    await singleDialog
      .getByRole("textbox", { name: "Tags", exact: true })
      .fill("anatomy, heart");
    await singleDialog.getByRole("button", { name: "Save tags" }).click();
    await expect(singleDialog).toBeHidden();
    const heart = panel.getByTestId("media-tag-heart");
    await expect(heart).toBeVisible();

    await second.click();
    await second.dragTo(heart);
    await expect
      .poll(async () => {
        const detail = await (
          await request.get(`/v1/media/${ids[1]!}`)
        ).json();
        return detail.tags as string[];
      })
      .toContain("heart");

    await heart.click({ button: "right" });
    await page
      .getByTestId("media-tag-menu")
      .getByText("Rename tag…")
      .click();
    const manage = page.getByRole("dialog", { name: "Manage media tags" });
    await expect(manage).toBeVisible();
    await manage
      .getByRole("textbox", { name: /Rename/ })
      .fill("circulation");
    await manage.getByRole("button", { name: "Rename / merge" }).click();
    await expect(panel.getByTestId("media-tag-circulation")).toBeVisible();
  });
});

test("the single-image tag dialog suggests existing media tags", async ({
  page,
  request,
}) => {
  const token = `suggest-${Date.now()}`;
  const tag = `cardio-${Date.now()}`;
  const target = await uploadThroughApi(
    request,
    `${token}-${tag}.png`,
    solidPng(31, 21, [60, 20, 90]),
  );
  const vocabulary = await uploadThroughApi(
    request,
    `${token}-vocabulary.png`,
    solidPng(32, 22, [20, 60, 90]),
  );
  const tagged = await request.patch(`/v1/media/${vocabulary}`, {
    data: { tags: [tag] },
  });
  expect(tagged.status()).toBe(200);

  await page.goto("/");
  const panel = await openMediaPanel(page);
  const search = panel.getByLabel("Search media names and tags");
  await search.fill(token);
  await search.press("Enter");
  const row = panel.getByTestId(`media-row-${target}`);
  await expect(row).toBeVisible();
  await row.click();
  await row.click({ button: "right" });
  await page.getByTestId("media-row-menu").getByText("Edit tags…").click();

  const dialog = page.getByRole("dialog", { name: "Edit media tags" });
  await expect(dialog).toBeVisible();
  const suggestions = dialog.getByTestId("media-tag-suggestions");
  await expect(suggestions).toBeVisible();
  const chip = suggestions.getByRole("button", {
    name: `Add suggested tag ${tag}`,
  });
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(
    dialog.getByRole("textbox", { name: "Tags", exact: true }),
  ).toHaveValue(new RegExp(tag));
  await dialog.getByRole("button", { name: "Save tags" }).click();
  await expect(dialog).toBeHidden();

  await expect
    .poll(async () => {
      const detail = await (await request.get(`/v1/media/${target}`)).json();
      return detail.tags as string[];
    })
    .toContain(tag);
});
